// V2 driver duty app: driver login, see assigned trips, full lifecycle (enroute → arrived → start-OTP → complete-OTP), two-way ratings, isolation.
// Usage: node driver-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}), ...(o.d ? { 'X-Driver-Token': o.d } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  // Seeded car DL1CAB1234 has driver mobile 9876543210 — register the driver with that number.
  let r = await j('/api/driver/register', { method: 'POST', body: { name: 'Demo Driver', phone: '9876543210', password: 'driver2026x' } });
  ok(r.s === 201 && r.d.token, 'driver can register');
  const drv = r.d.token;
  r = await j('/api/driver/login', { method: 'POST', body: { login: '9876543210', password: 'driver2026x' } });
  ok(r.s === 200 && r.d.token, 'driver can log in by mobile');

  // A customer booking, confirmed and assigned to DL1CAB1234.
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Rider', phone: '9844455566', email: 'rider@example.com', password: 'rider2026xx' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const bk = await j('/api/bookings', { method: 'POST', c, body: { from: CP, to: NOIDA, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Rider', age: 30, gender: 'M' }], luggage: {}, customer: { name: 'Rider', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = bk.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: bk.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '512121212121' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });

  // Driver sees the trip
  r = await j('/api/driver/trips', { d: drv });
  ok(r.s === 200 && r.d.some((t) => t.id === id), 'driver sees the assigned trip', r.d.map((t) => t.id));
  r = await j(`/api/driver/trips/${id}`, { d: drv });
  ok(r.s === 200 && r.d.next === 'enroute' && r.d.customer.phone === '9844455566', 'duty view shows next=enroute + customer phone to call', r.d.next);

  // Lifecycle
  r = await j(`/api/driver/trips/${id}/enroute`, { method: 'POST', d: drv, body: {} });
  ok(r.s === 200 && r.d.enrouteAt && r.d.next === 'arrived', 'start duty → en route, next=arrived');
  r = await j(`/api/driver/trips/${id}/arrived`, { method: 'POST', d: drv, body: {} });
  ok(r.s === 200 && r.d.arrivedAt && r.d.next === 'start', 'arrived → next=start');

  // Start needs the customer OTP
  r = await j(`/api/driver/trips/${id}/start`, { method: 'POST', d: drv, body: { otp: '000000' } });
  ok(r.s === 400, 'start without a valid OTP is rejected');
  r = await j(`/api/driver/trips/${id}/start-otp`, { method: 'POST', d: drv, body: {} });
  const startOtp = r.d.otp?.devOtp;
  ok(r.s === 200 && startOtp, 'start-OTP issued to customer (dev code returned)');
  r = await j(`/api/driver/trips/${id}/start`, { method: 'POST', d: drv, body: { otp: startOtp } });
  ok(r.s === 200 && r.d.status === 'on_trip' && r.d.startedAt, 'ride starts with the correct OTP');

  // Complete needs the end OTP
  r = await j(`/api/driver/trips/${id}/end-otp`, { method: 'POST', d: drv, body: {} });
  const endOtp = r.d.otp?.devOtp;
  ok(r.s === 200 && endOtp, 'end-OTP issued to customer');
  r = await j(`/api/driver/trips/${id}/complete`, { method: 'POST', d: drv, body: { otp: endOtp } });
  ok(r.s === 200 && r.d.status === 'completed' && r.d.endedAt, 'ride completes with the correct OTP');

  // Ratings
  r = await j(`/api/driver/trips/${id}/rate`, { method: 'POST', d: drv, body: { rating: 5, review: 'Polite customer' } });
  ok(r.s === 200, 'driver rates the customer');
  r = await j(`/api/driver/trips/${id}/rate`, { method: 'POST', d: drv, body: { rating: 4 } });
  ok(r.s === 400, 'driver cannot rate twice');
  r = await j(`/api/bookings/${id}/rate`, { method: 'POST', c, body: { rating: 5, review: 'Great driver' } });
  ok(r.s === 200, 'customer rates the driver');
  r = await j('/api/driver/me', { d: drv });
  ok(r.s === 200 && r.d.rating === 5 && r.d.ratingCount === 1, 'driver average rating updated from customer rating', { rating: r.d.rating, n: r.d.ratingCount });

  // Isolation: a different driver cannot act on this trip
  const drv2 = (await j('/api/driver/register', { method: 'POST', body: { name: 'Other', phone: '9811199999', password: 'driver2026x' } })).d.token;
  r = await j('/api/driver/trips', { d: drv2 });
  ok(r.s === 200 && r.d.length === 0, 'an unrelated driver sees no trips');
  r = await j(`/api/driver/trips/${id}/enroute`, { method: 'POST', d: drv2, body: {} });
  ok(r.s === 403, "an unrelated driver cannot act on someone else's trip");

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
