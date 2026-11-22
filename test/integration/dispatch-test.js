// Scheduler test: an assigned ride whose pickup comes within 20 min gets its link sent automatically.
// Usage: node dispatch-test.js <baseUrl> <dataDir>
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const [B, dataDir] = process.argv.slice(2);
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Sched Tester', phone: '9873333333', email: 'sched@example.com', password: 'sched2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Sched Tester', age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Sched Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '599999999999' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  r = await j(`/api/bookings/${id}`, { c });
  console.log('before: state', r.d.live.state, 'sent', r.d.live.sentAt);
  // Simulate time passing: pickup is now 10 minutes away
  const db = new DatabaseSync(path.join(dataDir, 'shubh-travel.db'));
  db.prepare('UPDATE bookings SET pickup_at = ? WHERE id = ?').run(new Date(Date.now() + 10 * 60000).toISOString(), id);
  db.close();
  for (let i = 0; i < 14; i++) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await j(`/api/bookings/${id}`, { c });
    if (r.d.live.sentAt) break;
  }
  const pass = r.d.live.state === 'active' && !!r.d.live.sentAt && r.d.events.some((e) => e.type === 'live_link');
  console.log('after: state', r.d.live.state, 'sent', r.d.live.sentAt);
  console.log(pass ? 'PASS scheduler sent the link automatically once pickup was within 20 minutes' : 'FAIL scheduler did not send');
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
