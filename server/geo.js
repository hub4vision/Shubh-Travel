const { osrmUrl, nominatimUrl } = require('./config');

// Popular Delhi NCR points (works offline; free-text search falls back to OpenStreetMap Nominatim)
const PLACES = [
  { name: 'IGI Airport Terminal 1 (T1)', city: 'New Delhi', lat: 28.5562, lng: 77.1180, airport: true },
  { name: 'IGI Airport Terminal 2 (T2)', city: 'New Delhi', lat: 28.5550, lng: 77.0870, airport: true },
  { name: 'IGI Airport Terminal 3 (T3)', city: 'New Delhi', lat: 28.5552, lng: 77.0844, airport: true },
  { name: 'Hindon Airport', city: 'Ghaziabad', lat: 28.7076, lng: 77.3588, airport: true },
  { name: 'Noida International Airport, Jewar', city: 'Greater Noida', lat: 28.1760, lng: 77.6110, airport: true },
  { name: 'Connaught Place', city: 'New Delhi', lat: 28.6315, lng: 77.2167 },
  { name: 'New Delhi Railway Station', city: 'New Delhi', lat: 28.6430, lng: 77.2194 },
  { name: 'Hazrat Nizamuddin Railway Station', city: 'New Delhi', lat: 28.5888, lng: 77.2532 },
  { name: 'Old Delhi Railway Station', city: 'Delhi', lat: 28.6610, lng: 77.2280 },
  { name: 'Anand Vihar ISBT', city: 'Delhi', lat: 28.6469, lng: 77.3160 },
  { name: 'Kashmere Gate ISBT', city: 'Delhi', lat: 28.6675, lng: 77.2280 },
  { name: 'India Gate', city: 'New Delhi', lat: 28.6129, lng: 77.2295 },
  { name: 'Karol Bagh', city: 'New Delhi', lat: 28.6519, lng: 77.1909 },
  { name: 'Lajpat Nagar', city: 'New Delhi', lat: 28.5677, lng: 77.2433 },
  { name: 'Saket', city: 'New Delhi', lat: 28.5245, lng: 77.2066 },
  { name: 'Dwarka Sector 21', city: 'New Delhi', lat: 28.5523, lng: 77.0583 },
  { name: 'Rohini', city: 'Delhi', lat: 28.7383, lng: 77.0822 },
  { name: 'Janakpuri', city: 'New Delhi', lat: 28.6219, lng: 77.0878 },
  { name: 'Mayur Vihar', city: 'Delhi', lat: 28.6077, lng: 77.2937 },
  { name: 'Aerocity', city: 'New Delhi', lat: 28.5494, lng: 77.1216 },
  { name: 'Noida Sector 18', city: 'Noida', lat: 28.5708, lng: 77.3261 },
  { name: 'Noida Sector 62', city: 'Noida', lat: 28.6270, lng: 77.3650 },
  { name: 'Noida City Centre', city: 'Noida', lat: 28.5747, lng: 77.3560 },
  { name: 'Greater Noida Pari Chowk', city: 'Greater Noida', lat: 28.4646, lng: 77.5099 },
  { name: 'Gurugram Cyber City', city: 'Gurugram', lat: 28.4950, lng: 77.0895 },
  { name: 'Gurugram Sohna Road', city: 'Gurugram', lat: 28.4089, lng: 77.0418 },
  { name: 'Gurugram MG Road', city: 'Gurugram', lat: 28.4795, lng: 77.0800 },
  { name: 'Manesar', city: 'Gurugram', lat: 28.3515, lng: 76.9428 },
  { name: 'Ghaziabad Raj Nagar', city: 'Ghaziabad', lat: 28.6857, lng: 77.4440 },
  { name: 'Indirapuram', city: 'Ghaziabad', lat: 28.6460, lng: 77.3695 },
  { name: 'Faridabad Sector 15', city: 'Faridabad', lat: 28.3960, lng: 77.3180 },
  { name: 'Ballabgarh', city: 'Faridabad', lat: 28.3410, lng: 77.3260 },
  { name: 'Sonipat', city: 'Sonipat', lat: 28.9931, lng: 77.0151 },
  { name: 'Meerut', city: 'Meerut', lat: 28.9845, lng: 77.7064 },
  { name: 'Agra (Taj Mahal)', city: 'Agra', lat: 27.1751, lng: 78.0421 },
  { name: 'Jaipur', city: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  { name: 'Haridwar', city: 'Haridwar', lat: 29.9457, lng: 78.1642 },
  { name: 'Rishikesh', city: 'Rishikesh', lat: 30.0869, lng: 78.2676 },
  { name: 'Mathura / Vrindavan', city: 'Mathura', lat: 27.5650, lng: 77.6593 },
  { name: 'Chandigarh', city: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
];

// Delhi NCR bounding box (used to bias search and to mark in-area trips)
const NCR = { minLat: 27.95, maxLat: 29.25, minLng: 76.60, maxLng: 77.95 };
const inNcr = (p) => p.lat >= NCR.minLat && p.lat <= NCR.maxLat && p.lng >= NCR.minLng && p.lng <= NCR.maxLng;

function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const cache = new Map();
async function cachedFetchJson(url, ms = 8000) {
  if (cache.has(url)) return cache.get(url);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'ShubhTravel/1.0 (cab booking app)', 'Accept-Language': 'en' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (cache.size > 500) cache.clear();
    cache.set(url, json);
    return json;
  } finally { clearTimeout(t); }
}

async function searchPlaces(q) {
  q = String(q || '').trim().toLowerCase();
  const local = PLACES.filter((p) => !q || (p.name + ' ' + p.city).toLowerCase().includes(q)).slice(0, 8)
    .map((p) => ({ ...p, source: 'preset' }));
  if (q.length < 3 || local.length >= 5) return local;
  try {
    const url = `${nominatimUrl}/search?format=json&limit=6&countrycodes=in&viewbox=${NCR.minLng},${NCR.maxLat},${NCR.maxLng},${NCR.minLat}&bounded=0&q=${encodeURIComponent(q)}`;
    const rows = await cachedFetchJson(url, 6000);
    const remote = rows.map((r) => ({
      name: r.display_name.split(',').slice(0, 3).join(','), city: '', lat: +r.lat, lng: +r.lon,
      airport: /airport|aerodrome/i.test(r.display_name + ' ' + (r.type || '')), source: 'osm',
    }));
    return [...local, ...remote].slice(0, 10);
  } catch { return local; }
}

/** Road route between points. Uses OSRM; falls back to straight-line × 1.35 road factor at 28 km/h. */
async function getRoute(from, to, via = []) {
  const pts = [from, ...via, to];
  for (const p of pts) if (!isFinite(p.lat) || !isFinite(p.lng)) throw new Error('Invalid coordinates');
  try {
    const coords = pts.map((p) => `${(+p.lng).toFixed(5)},${(+p.lat).toFixed(5)}`).join(';');
    const j = await cachedFetchJson(`${osrmUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`);
    if (j.code !== 'Ok' || !j.routes?.length) throw new Error('No route');
    const r = j.routes[0];
    const steps = r.legs.flatMap((l) => l.steps).filter((s) => s.distance > 300 && s.name)
      .map((s) => ({ name: s.name, km: Math.round(s.distance / 100) / 10, maneuver: `${s.maneuver.type}${s.maneuver.modifier ? ' ' + s.maneuver.modifier : ''}` }));
    return {
      source: 'osrm', distanceKm: r.distance / 1000, durationMin: (r.duration / 60) * 1.25, // traffic factor for NCR
      geometry: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]), steps: steps.slice(0, 40),
    };
  } catch {
    let km = 0;
    for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1], pts[i]);
    km *= 1.35;
    return { source: 'estimate', distanceKm: km, durationMin: (km / 28) * 60, geometry: pts.map((p) => [p.lat, p.lng]), steps: [] };
  }
}

module.exports = { PLACES, NCR, inNcr, haversineKm, searchPlaces, getRoute };
