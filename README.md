# myidealis — idealista-style dual-mode property map

Replica of [idealista.com](https://www.idealista.com)'s property-browsing map
experience, built on the same technology stack the idealista team describes
in their engineering write-ups:

> **Google Maps + Node.js + CartoCSS**, with a custom tile server that
> pre-renders pins into PNG tiles when a viewport is too dense for the
> browser to draw every pin individually.

This repository contains the _web_ side of that architecture (the
"draw-a-search" feature is intentionally out of scope for the first cut —
focus here is on the tile-vs-markers switching behaviour).

---

## The one behaviour that makes idealista feel fast

Every time the map settles (`idle` event), the client asks the server
**how many listings are inside the current viewport**. Then:

| result count       | what the client renders                                                      |
|--------------------|------------------------------------------------------------------------------|
| `> 400` (default)  | A **pre-rendered PNG tile overlay** produced by node-mapnik + CartoCSS.      |
| `≤ 400`            | **Real clickable `google.maps.Marker`s** with price labels and info windows. |

The switch is **count-based**, not zoom-based — exactly like idealista.
Pan a dense city centre a few pixels into a quieter neighbourhood and
the result count drops under 400, so the server hands back GeoJSON and
the frontend instantly swaps tiles for clickable markers.

The screenshots the user shared of idealista.com show the same pattern:
at country / autonomous-region level every listing is a small yellow
dot baked into a tile, but zooming into the Goya district of Madrid
reveals real price labels you can click.

---

## Stack

- **Frontend:** vanilla JS + Google Maps JavaScript API (`ImageMapType` +
  `AdvancedMarkerElement`).
- **Backend:** Node.js + Express.
- **Spatial index:** in-memory [`rbush`](https://github.com/mourner/rbush)
  R-tree over ~500 000 synthetic listings. Bbox lookups are sub-20 ms
  even for a full-Spain viewport.
- **Tile server:** [`node-mapnik`](https://github.com/mapnik/node-mapnik)
  driven by a [CartoCSS](https://cartocss.readthedocs.io/) style (compiled
  to Mapnik XML with the `carto` CLI). Rendered tiles are cached in an
  LRU keyed by `(z, x, y)`.
- **Data:** `data/generate.js` synthesises ~500 k listings clustered
  around 38 Spanish cities, with Gaussian falloff and realistic price
  spread. No real idealista data is used.

---

## Running locally

```bash
npm install
# Generates listings.csv on first run if missing.
export GOOGLE_MAPS_API_KEY=AIza...
npm start
# → http://localhost:8080
```

### Config knobs

| env var                 | default | meaning                                                |
|-------------------------|---------|--------------------------------------------------------|
| `PORT`                  | `8080`  | HTTP port                                              |
| `LISTING_THRESHOLD`     | `400`   | Switch from tiles to markers when count ≤ threshold    |
| `GOOGLE_MAPS_API_KEY`   | —       | Injected into the frontend via `GET /config.js`         |

---

## API

```
GET /api/count?bbox=<w>,<s>,<e>,<n>
    → { count: N, threshold: 400 }

GET /api/listings?bbox=<w>,<s>,<e>,<n>
    → { count, listings: [...] }   (returns 413 if count > threshold)

GET /api/listing/:id
    → { id, price, lon, lat, rooms, size, operation }

GET /tiles/:z/:x/:y.png
    → image/png (pre-rendered CartoCSS pins)

GET /config.js
    → populates window.__CONFIG__ for the frontend
```

---

## Why in-memory and not PostGIS?

idealista uses Apache Solr + Java for the real thing, which can easily
shard a billion points. For a 500 k-point demo, loading the CSV straight
into an in-process R-tree is 100 % sufficient (lookups are faster than
PostGIS round-trips, and deployment is trivial). The tile server
similarly reads points from the same CSV via mapnik's `csv` input plugin
— keeping the whole stack single-process and single-container.

---

## Project layout

```
cartocss/        project.mml + style.mss  (→ style.xml at build time)
data/            generate.js + listings.csv
public/          static frontend (index.html, app.js, style.css)
server/          Express app, tile renderer, R-tree query endpoints
Dockerfile       Debian-based image for Fly.io deploy
```
