// Rapido-style invoice data. Usage: node inv-test.js <baseUrl> <appLog>
const fs = require('fs');
const [B, appLog] = process.argv.slice(2);
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Inv Tester', phone: '9876612345', email: 'inv@example.com', password: 'inv2026xx' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  // Pickup in Noida (Uttar Pradesh) → place of supply UP; supplier Shubh Collection is in UP (GSTIN 09…) → CGST + SGST
  const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, to: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Inv Tester', age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Inv Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'Cash', force: true } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });
  await new Promise((res) => setTimeout(res, 1100));
  const pts = [[28.5708, 77.3261], [28.58, 77.30], [28.60, 77.27], [28.62, 77.24]];
  for (const [la, lo] of pts) { await fetch(`${B}/gps/osmand?id=dzire01&lat=${la}&lon=${lo}&timestamp=${Math.floor(Date.now() / 1000)}&speed=20`); await new Promise((res) => setTimeout(res, 1100)); }
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'completed' } });
  await new Promise((res) => setTimeout(res, 500));
  r = await j(`/api/bookings/${id}/invoice`, { c });
  const v = r.d;
  ok(v.supplierState === 'Uttar Pradesh' && v.placeOfSupply === 'Uttar Pradesh', 'supplier UP, place of supply UP (Noida pickup)', { s: v.supplierState, p: v.placeOfSupply });
  ok(v.tax.length === 3 && v.tax[0].amount > 0 && v.tax[1].amount > 0 && v.tax[2].amount === 0 && /CGST \(2.5%\)/.test(v.tax[0].label), 'intra-state: CGST 2.5% + SGST 2.5%, IGST 0', v.tax);
  ok(v.sac === '996412' && /Taxi services/.test(v.sacDesc), 'SAC 996412 with description');
  ok(v.ride.actual && v.ride.km > 5 && v.ride.minutes >= 0 && v.ride.path.length >= 3, 'actual GPS distance, duration and route path for the map', v.ride);
  ok(v.booking.vehicle?.number === 'DL1CAB1234' && v.booking.vehicle?.driverName, 'vehicle number and driver name included');
  ok(v.booking.payment.method === 'Cash', 'payment method recorded (Cash)');
  const log = fs.readFileSync(appLog, 'utf8');
  ok(new RegExp(`\\[EMAIL:console\\] inv@example.com: Shubh-Travel ride receipt – ${id}`).test(log) && log.includes(`/#/invoice/${id}`), 'ride receipt email with invoice link sent after the trip');
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
