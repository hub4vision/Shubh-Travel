// Final invoice shows the actual GPS path the driver drove: feed GPS pings during the trip, then the invoice carries ride.path.
// Usage: node invoice-gps-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const from = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'GPS Rider', phone: '9811122233', email: 'gps@example.com', password: 'gpsrider26x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const b = await j('/api/bookings', { method: 'POST', c, body: { from, to, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'GPS Rider', age: 35, gender: 'M' }], luggage: {}, customer: { name: 'GPS Rider', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '512312312312' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });

  // Drive the car: ~8 GPS pings interpolated from pickup to drop (device dzire01 in dev), timestamped now.
  const N = 8;
  for (let i = 0; i <= N; i++) {
    const lat = from.lat + ((to.lat - from.lat) * i) / N, lng = from.lng + ((to.lng - from.lng) * i) / N;
    await fetch(`${B}/gps/osmand?id=dzire01&lat=${lat}&lon=${lng}&timestamp=${Date.now()}&speed=10`);
  }
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'completed' } });

  const inv = await j(`/api/bookings/${id}/invoice`, { t: owner });
  ok(inv.s === 200 && inv.d.ride, 'invoice loads with a ride section');
  ok(inv.d.ride.path && inv.d.ride.path.length > 1, 'invoice carries the recorded GPS path', inv.d.ride.path?.length);
  ok(inv.d.ride.actual === true, 'distance is marked GPS-actual (not planned)', inv.d.ride.actual);
  ok(inv.d.ride.km > 0, 'GPS distance is recorded', inv.d.ride.km);
  ok(inv.d.ride.path.every((p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1])), 'each path point is a [lat,lng] pair');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
