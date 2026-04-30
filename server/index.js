/*
 * idealista-style map backend.
 *
 * Two-mode visualisation:
 *   - count > THRESHOLD  -> pre-rendered PNG tiles via node-mapnik + CartoCSS.
 *   - count <= THRESHOLD -> GeoJSON of listings the client turns into clickable markers.
 *
 * The threshold is evaluated per viewport (bbox + zoom) on every `idle`,
 * so panning a tiny bit can flip the mode without zooming.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const express = require('express');
const compression = require('compression');
const morgan = require('morgan');
const RBush = require('rbush').default;
const { LRUCache } = require('lru-cache');
const mapnik = require('mapnik');

const ROOT = path.join(__dirname, '..');
const DATA_CSV = path.join(ROOT, 'data', 'listings.csv');
const CARTO_DIR = path.join(ROOT, 'cartocss');
const MML = path.join(CARTO_DIR, 'project.mml');
const XML = path.join(CARTO_DIR, 'style.xml');
const PUBLIC_DIR = path.join(ROOT, 'public');

const PORT = parseInt(process.env.PORT || '8080', 10);
const THRESHOLD = parseInt(process.env.LISTING_THRESHOLD || '400', 10);
const TILE_SIZE = 256;
const MERC_R = 6378137;
const MERC_HALF = Math.PI * MERC_R;

// ---- Generate data on first boot if missing ----
if (!fs.existsSync(DATA_CSV)) {
  console.log('[data] listings.csv missing; generating ~500k synthetic listings…');
  execFileSync(process.execPath, [path.join(ROOT, 'data', 'generate.js'), '500000'], {
    stdio: 'inherit',
  });
}

// ---- Mapnik setup ----
mapnik.register_datasource(path.join(mapnik.settings.paths.input_plugins, 'csv.input'));
mapnik.register_fonts(mapnik.settings.paths.fonts);

function buildStyle() {
  // Only rebuild if MML is newer than XML (or XML missing).
  try {
    const s1 = fs.statSync(MML).mtimeMs;
    const s2 = fs.statSync(XML).mtimeMs;
    if (s1 < s2) return;
  } catch (_) {}
  console.log('[carto] compiling project.mml -> style.xml');
  const cartoBin = path.join(ROOT, 'node_modules', '.bin', 'carto');
  const out = execFileSync(cartoBin, ['project.mml'], { cwd: CARTO_DIR });
  fs.writeFileSync(XML, out);
}
buildStyle();

const styleXml = fs.readFileSync(XML, 'utf8');
const MERC = new mapnik.Projection(
  '+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 ' +
  '+k=1.0 +units=m +nadgrids=@null +wktext +no_defs +over'
);

// ---- Load data into memory + R-tree ----
console.log('[data] loading', DATA_CSV);
const raw = fs.readFileSync(DATA_CSV, 'utf8');
const lines = raw.split('\n');
const header = lines.shift(); // id,price,lon,lat,rooms,size,operation
const listings = new Array(lines.length);
const tree = new RBush();
const items = [];
let count = 0;
for (const line of lines) {
  if (!line) continue;
  const [id, price, lon, lat, rooms, size, operation] = line.split(',');
  const L = parseFloat(lon);
  const A = parseFloat(lat);
  const P = parseInt(price, 10);
  const r = parseInt(rooms, 10);
  const s = parseInt(size, 10);
  const rec = { id: +id, price: P, lon: L, lat: A, rooms: r, size: s, operation };
  listings[count++] = rec;
  items.push({ minX: L, minY: A, maxX: L, maxY: A, rec });
}
listings.length = count;
tree.load(items);
console.log('[data] indexed', count, 'listings');

// ---- Tile math (Google / XYZ scheme) ----
function tileBounds(z, x, y) {
  const n = Math.pow(2, z);
  const lon1 = x / n * 360 - 180;
  const lon2 = (x + 1) / n * 360 - 180;
  const lat1 = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const lat2 = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n))) * 180 / Math.PI;
  return [Math.min(lon1, lon2), Math.min(lat1, lat2), Math.max(lon1, lon2), Math.max(lat1, lat2)];
}

function lonLatToMerc(lon, lat) {
  const x = lon * MERC_HALF / 180;
  let y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (Math.PI / 180);
  y = y * MERC_HALF / 180;
  return [x, y];
}

// ---- Tile cache + render concurrency limit ----
const tileCache = new LRUCache({ max: 4000, ttl: 1000 * 60 * 60 });
const MAX_CONCURRENT = parseInt(process.env.TILE_CONCURRENCY || '4', 10);
let inFlight = 0;
const waiters = [];
function acquire() {
  return new Promise((resolve) => {
    const tryAcquire = () => {
      if (inFlight < MAX_CONCURRENT) { inFlight++; resolve(); }
      else waiters.push(tryAcquire);
    };
    tryAcquire();
  });
}
function release() {
  inFlight--;
  const w = waiters.shift();
  if (w) w();
}

function renderTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) return Promise.resolve(hit);

  return new Promise((resolve, reject) => {
    const map = new mapnik.Map(TILE_SIZE, TILE_SIZE);
    map.bufferSize = 32;
    map.fromString(styleXml, { strict: false, base: CARTO_DIR + '/' }, (err) => {
      if (err) return reject(err);
      const [w, s, e, n] = tileBounds(z, x, y);
      const [minx, miny] = lonLatToMerc(w, s);
      const [maxx, maxy] = lonLatToMerc(e, n);
      map.extent = [minx, miny, maxx, maxy];
      const im = new mapnik.Image(TILE_SIZE, TILE_SIZE);
      map.render(im, { scale: 1 }, (err, im) => {
        if (err) return reject(err);
        im.encode('png', (err, buf) => {
          if (err) return reject(err);
          tileCache.set(key, buf);
          resolve(buf);
        });
      });
    });
  });
}

// ---- Spatial query helpers ----
function queryBbox(bbox) {
  const [w, s, e, n] = bbox;
  return tree.search({ minX: w, minY: s, maxX: e, maxY: n });
}

// ---- Express ----
const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(morgan('tiny'));

// Inject Google Maps API key into frontend.
app.get('/config.js', (_req, res) => {
  res.type('application/javascript').send(
    `window.__CONFIG__ = ${JSON.stringify({
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
      listingThreshold: THRESHOLD,
      totalListings: count,
    })};`
  );
});

function parseBbox(q) {
  if (!q.bbox) return null;
  const parts = q.bbox.split(',').map(Number);
  if (parts.length !== 4 || parts.some(isNaN)) return null;
  const [w, s, e, n] = parts;
  if (w >= e || s >= n) return null;
  return [w, s, e, n];
}

app.get('/api/count', (req, res) => {
  const bbox = parseBbox(req.query);
  if (!bbox) return res.status(400).json({ error: 'bad bbox' });
  const hits = queryBbox(bbox);
  res.json({ count: hits.length, threshold: THRESHOLD });
});

app.get('/api/listings', (req, res) => {
  const bbox = parseBbox(req.query);
  if (!bbox) return res.status(400).json({ error: 'bad bbox' });
  const hits = queryBbox(bbox);
  if (hits.length > THRESHOLD) {
    return res.status(413).json({ error: 'too_many', count: hits.length, threshold: THRESHOLD });
  }
  res.json({
    count: hits.length,
    listings: hits.map(h => h.rec),
  });
});

app.get('/api/listing/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = listings[id - 1];
  if (!rec || rec.id !== id) return res.status(404).json({ error: 'not found' });
  res.json(rec);
});

// 1x1 transparent PNG for empty tiles (skip mapnik render entirely).
const EMPTY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=',
  'base64'
);

app.get('/tiles/:z/:x/:y.png', async (req, res) => {
  const z = parseInt(req.params.z, 10);
  const x = parseInt(req.params.x, 10);
  const y = parseInt(req.params.y, 10);
  if ([z, x, y].some(Number.isNaN) || z < 0 || z > 20) return res.status(400).end();
  // Cache hit fast-path (no semaphore).
  const key = `${z}/${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) {
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(hit);
  }
  // Empty-tile fast-path: skip mapnik for tiles with no listings.
  const [w, s, e, n] = tileBounds(z, x, y);
  const tileHits = tree.collides({ minX: w, minY: s, maxX: e, maxY: n });
  if (!tileHits) {
    tileCache.set(key, EMPTY_PNG);
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(EMPTY_PNG);
  }
  await acquire();
  try {
    const buf = await renderTile(z, x, y);
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    console.error('[tile]', z, x, y, err);
    res.status(500).end();
  } finally {
    release();
  }
});

app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] listening on http://0.0.0.0:${PORT}`);
});
