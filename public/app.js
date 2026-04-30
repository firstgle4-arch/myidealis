/*
 * idealista-like dual-mode map viewer.
 *
 * Every time the map goes idle we hit /api/count. If the viewport has
 * more than CONFIG.listingThreshold results we swap to a pre-rendered
 * CartoCSS PNG tile overlay (non-interactive pins). Otherwise we fetch
 * the actual listings and draw them as clickable Google Maps markers.
 *
 * Switching depends on the result count only, not on zoom level — so
 * panning a densely-populated viewport a few pixels off the city
 * centre will instantly swap tiles for clickable markers when count
 * drops under the threshold, matching idealista.com behaviour.
 */

const CFG = window.__CONFIG__;

const state = {
  map: null,
  tileOverlay: null,
  markers: [],
  info: null,
  mode: null,
  seq: 0,
  markerLib: null,
};

function fmtNum(n) { return n.toLocaleString('es-ES'); }
function fmtPrice(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(2).replace(/\.?0+$/, '') + 'M€';
  if (n >= 1000) return Math.round(n / 1000).toLocaleString('es-ES') + 'K€';
  return n + '€';
}

function setCount(count) {
  document.getElementById('count').innerText = `${fmtNum(count)} listings for sale`;
}
function setMode(mode, count, rendered) {
  state.mode = mode;
  const el = document.getElementById('mode-pill');
  if (mode === 'tiles') {
    el.innerHTML = `<span class="tiles">◧ tiles · ${fmtNum(count)} pins (pan/zoom until ≤ ${CFG.listingThreshold} to click)</span>`;
  } else {
    el.innerHTML = `<span class="markers">◉ ${fmtNum(rendered || count)} clickable markers</span>`;
  }
}
function dbg(msg) { document.getElementById('debug').innerText = msg; }

function clearMarkers() {
  for (const m of state.markers) {
    if (m.setMap) m.setMap(null);
    else m.map = null;
  }
  state.markers = [];
  if (state.info) { state.info.close(); state.info = null; }
}
function clearTiles() {
  if (state.tileOverlay) {
    state.map.overlayMapTypes.clear();
    state.tileOverlay = null;
  }
}

function ensureTileOverlay() {
  if (state.tileOverlay) return;
  const layer = new google.maps.ImageMapType({
    name: 'listings',
    tileSize: new google.maps.Size(256, 256),
    minZoom: 0,
    maxZoom: 20,
    opacity: 1,
    getTileUrl: (coord, zoom) => {
      const n = 1 << zoom;
      const x = ((coord.x % n) + n) % n;
      if (coord.y < 0 || coord.y >= n) return null;
      return `/tiles/${zoom}/${x}/${coord.y}.png`;
    },
  });
  state.map.overlayMapTypes.push(layer);
  state.tileOverlay = layer;
}

function buildMarker(L) {
  const showPrice = state.map.getZoom() >= 13;
  const el = document.createElement('div');
  if (showPrice) {
    el.className = 'price-marker';
    el.textContent = fmtPrice(L.price);
  } else {
    el.className = 'dot-marker';
  }
  const m = new state.markerLib.AdvancedMarkerElement({
    position: { lat: L.lat, lng: L.lon },
    content: el,
    map: state.map,
    gmpClickable: true,
  });
  m.addListener('click', () => openInfo(m, L));
  return m;
}

function showListingsAsMarkers(listings) {
  clearTiles();
  clearMarkers();
  state.info = new google.maps.InfoWindow();
  for (const L of listings) state.markers.push(buildMarker(L));
}

function openInfo(anchor, L) {
  const isRent = L.operation === 'rent';
  const html = `
    <div class="iw">
      <h3>${isRent ? 'For rent' : 'For sale'} · #${L.id}</h3>
      <div class="price">${isRent ? fmtNum(L.price) + '€ / month' : fmtNum(L.price) + '€'}</div>
      <div class="meta">${L.rooms} rooms · ${L.size} m²</div>
      <div class="meta">${L.lat.toFixed(4)}, ${L.lon.toFixed(4)}</div>
    </div>`;
  state.info.setContent(html);
  state.info.open({ anchor, map: state.map });
}

async function refresh() {
  if (!state.map) return;
  const b = state.map.getBounds();
  if (!b) return;
  const ne = b.getNorthEast();
  const sw = b.getSouthWest();
  const bbox = [sw.lng(), sw.lat(), ne.lng(), ne.lat()]
    .map(n => n.toFixed(6)).join(',');
  const z = state.map.getZoom();
  const seq = ++state.seq;

  try {
    const r = await fetch(`/api/count?bbox=${bbox}&z=${z}`);
    if (!r.ok) throw new Error('count ' + r.status);
    const { count, threshold } = await r.json();
    if (seq !== state.seq) return;
    setCount(count);

    if (count > threshold) {
      clearMarkers();
      ensureTileOverlay();
      setMode('tiles', count);
      dbg(`z=${z}\nbbox=${bbox}\ncount=${count} > ${threshold} → tiles`);
    } else {
      const r2 = await fetch(`/api/listings?bbox=${bbox}`);
      if (!r2.ok) throw new Error('listings ' + r2.status);
      const { listings } = await r2.json();
      if (seq !== state.seq) return;
      showListingsAsMarkers(listings);
      setMode('markers', count, listings.length);
      dbg(`z=${z}\nbbox=${bbox}\ncount=${count} ≤ ${threshold} → ${listings.length} markers`);
    }
  } catch (err) {
    console.error(err);
    dbg('error: ' + err.message);
  }
}

window.__boot = async function boot() {
  state.markerLib = await google.maps.importLibrary('marker');
  state.map = new google.maps.Map(document.getElementById('map'), {
    center: { lat: 40.0, lng: -3.5 },
    zoom: 6,
    minZoom: 3,
    mapId: 'DEMO_MAP_ID',
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: true,
    gestureHandling: 'greedy',
  });
  state.map.addListener('idle', refresh);
};
