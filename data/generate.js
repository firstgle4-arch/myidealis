// Synthetic Spanish real-estate listings generator.
// Creates ~500k listings clustered around major Spanish cities.
const fs = require('fs');
const path = require('path');

const CITIES = [
  { name: 'Madrid',    lon: -3.7038, lat: 40.4168, weight: 90, priceMean: 450000 },
  { name: 'Barcelona', lon:  2.1734, lat: 41.3851, weight: 70, priceMean: 520000 },
  { name: 'Valencia',  lon: -0.3763, lat: 39.4699, weight: 45, priceMean: 280000 },
  { name: 'Seville',   lon: -5.9845, lat: 37.3891, weight: 40, priceMean: 260000 },
  { name: 'Zaragoza',  lon: -0.8891, lat: 41.6488, weight: 25, priceMean: 210000 },
  { name: 'Malaga',    lon: -4.4214, lat: 36.7213, weight: 30, priceMean: 290000 },
  { name: 'Bilbao',    lon: -2.9253, lat: 43.2630, weight: 22, priceMean: 330000 },
  { name: 'Alicante',  lon: -0.4810, lat: 38.3452, weight: 22, priceMean: 230000 },
  { name: 'Palma',     lon:  2.6502, lat: 39.5696, weight: 18, priceMean: 380000 },
  { name: 'Cordoba',   lon: -4.7794, lat: 37.8882, weight: 15, priceMean: 190000 },
  { name: 'Granada',   lon: -3.5986, lat: 37.1773, weight: 15, priceMean: 220000 },
  { name: 'Murcia',    lon: -1.1307, lat: 37.9922, weight: 15, priceMean: 180000 },
  { name: 'Vigo',      lon: -8.7208, lat: 42.2406, weight: 12, priceMean: 210000 },
  { name: 'Gijon',     lon: -5.6611, lat: 43.5322, weight: 10, priceMean: 180000 },
  { name: 'Toledo',    lon: -4.0273, lat: 39.8628, weight: 8,  priceMean: 220000 },
  { name: 'Salamanca', lon: -5.6635, lat: 40.9651, weight: 8,  priceMean: 200000 },
  { name: 'Valladolid',lon: -4.7245, lat: 41.6523, weight: 10, priceMean: 180000 },
  { name: 'Leon',      lon: -5.5709, lat: 42.5987, weight: 8,  priceMean: 160000 },
  { name: 'Santander', lon: -3.8099, lat: 43.4623, weight: 10, priceMean: 270000 },
  { name: 'Pamplona',  lon: -1.6432, lat: 42.8125, weight: 10, priceMean: 240000 },
  { name: 'Badajoz',   lon: -6.9700, lat: 38.8794, weight: 7,  priceMean: 150000 },
  { name: 'Caceres',   lon: -6.3722, lat: 39.4753, weight: 6,  priceMean: 150000 },
  { name: 'Cadiz',     lon: -6.2920, lat: 36.5298, weight: 10, priceMean: 260000 },
  { name: 'Almeria',   lon: -2.4637, lat: 36.8340, weight: 8,  priceMean: 190000 },
  { name: 'Huelva',    lon: -6.9447, lat: 37.2614, weight: 7,  priceMean: 170000 },
  { name: 'Jaen',      lon: -3.7903, lat: 37.7796, weight: 6,  priceMean: 150000 },
  { name: 'Burgos',    lon: -3.7005, lat: 42.3440, weight: 7,  priceMean: 170000 },
  { name: 'Logrono',   lon: -2.4453, lat: 42.4627, weight: 7,  priceMean: 180000 },
  { name: 'Oviedo',    lon: -5.8447, lat: 43.3619, weight: 9,  priceMean: 180000 },
  { name: 'Tarragona', lon:  1.2445, lat: 41.1189, weight: 8,  priceMean: 230000 },
  { name: 'Castellon', lon:  0.0408, lat: 39.9864, weight: 8,  priceMean: 180000 },
  { name: 'Girona',    lon:  2.8214, lat: 41.9794, weight: 8,  priceMean: 260000 },
  { name: 'Lleida',    lon:  0.6200, lat: 41.6176, weight: 6,  priceMean: 180000 },
  { name: 'Albacete',  lon: -1.8585, lat: 38.9942, weight: 7,  priceMean: 150000 },
  { name: 'Ceuta',     lon: -5.3213, lat: 35.8894, weight: 3,  priceMean: 180000 },
  { name: 'Ibiza',     lon:  1.4321, lat: 38.9067, weight: 6,  priceMean: 600000 },
  { name: 'Marbella',  lon: -4.8858, lat: 36.5108, weight: 12, priceMean: 700000 },
  { name: 'Benidorm',  lon: -0.1319, lat: 38.5342, weight: 8,  priceMean: 240000 },
];

// Box-Muller for Gaussian random
function randn() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const TARGET = parseInt(process.argv[2] || '500000', 10);
const totalWeight = CITIES.reduce((s, c) => s + c.weight, 0);

const rows = ['id,price,lon,lat,rooms,size,operation'];
let id = 0;
for (const city of CITIES) {
  const n = Math.round((city.weight / totalWeight) * TARGET);
  // city listings: tight gaussian around city center
  for (let i = 0; i < n * 0.75; i++) {
    const sigma = 0.04; // ~4 km
    const lon = city.lon + randn() * sigma;
    const lat = city.lat + randn() * sigma * 0.8;
    const price = Math.max(55000, Math.round(city.priceMean * (0.4 + Math.abs(randn()) * 0.9)));
    const rooms = Math.max(1, Math.min(6, Math.round(2 + randn())));
    const size = Math.max(35, Math.round(60 + randn() * 40));
    const op = Math.random() < 0.7 ? 'sale' : 'rent';
    const p = op === 'rent' ? Math.max(400, Math.round(price / 280)) : price;
    rows.push(`${++id},${p},${lon.toFixed(6)},${lat.toFixed(6)},${rooms},${size},${op}`);
  }
  // suburban scatter
  for (let i = 0; i < n * 0.25; i++) {
    const sigma = 0.18; // ~18 km
    const lon = city.lon + randn() * sigma;
    const lat = city.lat + randn() * sigma * 0.8;
    const price = Math.max(45000, Math.round(city.priceMean * 0.75 * (0.4 + Math.abs(randn()) * 0.9)));
    const rooms = Math.max(1, Math.min(6, Math.round(2 + randn())));
    const size = Math.max(35, Math.round(60 + randn() * 40));
    const op = Math.random() < 0.7 ? 'sale' : 'rent';
    const p = op === 'rent' ? Math.max(350, Math.round(price / 280)) : price;
    rows.push(`${++id},${p},${lon.toFixed(6)},${lat.toFixed(6)},${rooms},${size},${op}`);
  }
}

// Clip to Iberian peninsula + Balearics + Canaries excluded
const filtered = rows.filter((r, i) => {
  if (i === 0) return true;
  const [_, _p, lon, lat] = r.split(',');
  const L = parseFloat(lon), A = parseFloat(lat);
  return L > -10 && L < 5 && A > 35 && A < 44.5;
});

const out = path.join(__dirname, 'listings.csv');
fs.writeFileSync(out, filtered.join('\n'));
console.log(`wrote ${filtered.length - 1} listings to ${out}`);
