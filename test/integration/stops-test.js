// Multi-stop trips: route through stops, stop charge, max 3, stored and shown. Usage: node stops-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 250))); if (!c) fails++; };
const j = async (p, o = {}) => { const r = await fetch(B + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); return { s: r.status, d: await r.json().catch(() => null) }; };
const from = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, to = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };
const s1 = { name: 'Akshardham Temple', lat: 28.6127, lng: 77.2773 }, s2 = { name: 'India Gate', lat: 28.6129, lng: 77.2295 };
const when = () => new Date(Date.now() + 30 * 3600e3).toISOString();
(async () => {
  let r = await j('/api/quote', { method: 'POST', body: { from, to, pickupAt: when() } }); const direct = r.d;
  r = await j('/api/quote', { method: 'POST', body: { from, to, stops: [s1, s2], pickupAt: when() } }); const via = r.d;
  ok(via.fare.stops === 2 && via.stops.length === 2, 'quote with 2 stops', via.fare);
  ok(via.route.distanceKm >= direct.route.distanceKm, `route goes through stops (${direct.route.distanceKm.toFixed(1)} km → ${via.route.distanceKm.toFixed(1)} km)`);
  ok(via.fare.lines.some((l) => /Stops on the way \(2\)/.test(l.label) && l.amount === 200), 'stop charge ₹100 × 2 on the bill', via.fare.lines);
  ok(via.fare.total > direct.fare.total, `fare rises with stops (₹${direct.fare.total} → ₹${via.fare.total})`);
  r = await j('/api/quote', { method: 'POST', body: { from, to, stops: [s1, s2, s1, s2], pickupAt: when() } }); ok(r.s === 400 && /up to 3/.test(r.d.error), 'max 3 stops', r.d);
  r = await j('/api/quote', { method: 'POST', body: { from, to, stops: [{ name: 'Nowhere', lat: 'x', lng: 1 }], pickupAt: when() } }); ok(r.s === 400 && /Stop 1/.test(r.d.error), 'bad stop rejected', r.d);
  r = await j('/api/quote', { method: 'POST', body: { from, tripType: 'rental', rentalPackage: '4h40', stops: [s1], pickupAt: when() } }); ok(r.s === 200 && !r.d.fare.stops, 'rentals ignore stops (car is yours for the hours)');
  // book with stops
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Stop Tester', phone: '9876511122', email: 'stops@example.com', password: 'stops2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp.devOtp } }); const c = r.d.token;
  r = await j('/api/bookings', { method: 'POST', c, body: { from, to, stops: [s1, s2], pickupAt: when(), passengers: [{ title: 'Mr', name: 'Stop Tester', age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Stop Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  ok(r.s === 201, 'booking with 2 stops created', r.d);
  const id = r.d.id;
  r = await j(`/api/bookings/${id}`, { c }); ok(r.d.route.stops.map((x) => x.name).join(' > ') === 'Akshardham Temple > India Gate' && r.d.fare.stops === 2, 'stops stored in order on the booking', r.d.route?.stops);
  r = await j(`/api/bookings/${id}/track`, { c }); ok(r.d.stops?.length === 2, 'tracking data includes stops');
  // round trip with a stop
  r = await j('/api/quote', { method: 'POST', body: { from, to: { name: 'Agra', lat: 27.1767, lng: 78.0081 }, stops: [{ name: 'Mathura', lat: 27.4924, lng: 77.6737 }], tripType: 'roundtrip', days: 1, pickupAt: when() } });
  ok(r.s === 200 && r.d.fare.stops === 1 && r.d.fare.tripType === 'roundtrip', `round trip via a stop: ₹${r.d?.fare?.total}`, r.d);
  // fixed route price not used when stopping on the way
  r = await j('/api/quote', { method: 'POST', body: { from, to: { name: 'Agra', lat: 27.1767, lng: 78.0081 }, pickupAt: when() } }); const fixed = r.d.fare;
  r = await j('/api/quote', { method: 'POST', body: { from, to: { name: 'Agra', lat: 27.1767, lng: 78.0081 }, stops: [{ name: 'Mathura', lat: 27.4924, lng: 77.6737 }], pickupAt: when() } });
  ok(fixed.fixedRoute === 'agra' && r.d.fare.total === fixed.total + 100 && r.d.fare.lines.some((l) => /Stops/.test(l.label)), `Agra: ₹${fixed.total} direct, ₹${r.d.fare.total} via Mathura (never cheaper than direct)`, r.d.fare.lines);
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
