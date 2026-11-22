// Simulates the Dzire's GPS device sending positions along a road route (OsmAnd/Traccar protocol).
// Usage: node scripts/simulate-gps.js [BOOKING_ID] [--device dzire01] [--url http://localhost:3000] [--interval 2] [--speedup 6] [--admin OFFICE_SESSION_TOKEN]
// With --admin (an owner/staff session token) the booking is read from the server at --url (e.g. the live site) instead of the local database.
const { getRoute, haversineKm } = require('../server/geo');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const bookingId = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const device = opt('device', 'dzire01');
const base = opt('url', 'http://localhost:3000');
const interval = Number(opt('interval', 2)) * 1000;
const speedup = Number(opt('speedup', 6)); // each tick advances simulated time by interval × speedup

(async () => {
  let from = { lat: 28.6315, lng: 77.2167, name: 'Connaught Place' };
  let to = { lat: 28.5708, lng: 77.3261, name: 'Noida Sector 18' };
  if (bookingId && opt('admin')) {
    const r = await fetch(`${base}/api/bookings/${encodeURIComponent(bookingId.toUpperCase())}`, { headers: { Authorization: 'Bearer ' + opt('admin') } });
    if (!r.ok) { console.error(`Could not load booking from ${base}: HTTP ${r.status}`); process.exit(1); }
    const b = await r.json();
    from = { lat: b.pickup.lat, lng: b.pickup.lng, name: b.pickup.name };
    to = { lat: b.drop.lat, lng: b.drop.lng, name: b.drop.name };
  } else if (bookingId) {
    const { db } = require('../server/db');
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId.toUpperCase());
    if (!b) { console.error('Booking not found'); process.exit(1); }
    from = { lat: b.pickup_lat, lng: b.pickup_lng, name: b.pickup_name };
    to = { lat: b.drop_lat, lng: b.drop_lng, name: b.drop_name };
  }
  const route = await getRoute(from, to);
  const pts = route.geometry;
  console.log(`Simulating ${device}: ${from.name} → ${to.name}, ${route.distanceKm.toFixed(1)} km, ${pts.length} points (${route.source})`);
  const kmh = 32;
  const stepKm = (kmh * (interval * speedup)) / 3600000;
  let i = 0, carry = 0;
  while (i < pts.length - 1) {
    let need = stepKm - carry;
    while (i < pts.length - 1) {
      const seg = haversineKm({ lat: pts[i][0], lng: pts[i][1] }, { lat: pts[i + 1][0], lng: pts[i + 1][1] });
      if (seg >= need) { carry = 0; const f = need / seg; pts[i] = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; break; }
      need -= seg; i++;
    }
    const [lat, lng] = pts[i];
    const nxt = pts[Math.min(i + 1, pts.length - 1)];
    const bearing = (Math.atan2(nxt[1] - lng, nxt[0] - lat) * 180) / Math.PI;
    const url = `${base}/gps/osmand?id=${device}&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&timestamp=${Math.floor(Date.now() / 1000)}&speed=${(kmh / 1.852).toFixed(1)}&bearing=${((bearing + 360) % 360).toFixed(0)}`;
    try { const r = await fetch(url); process.stdout.write(r.ok ? '.' : `[${r.status}]`); } catch (e) { process.stdout.write('x'); }
    await new Promise((r) => setTimeout(r, interval));
  }
  console.log('\nArrived at destination.');
})();
