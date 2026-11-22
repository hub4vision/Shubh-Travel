// Live tracking link lifecycle. Usage: node live-test.js <urlLead20> <urlLead200> <logLead200>
const fs = require('fs');
const [A, Bsrv, logB] = process.argv.slice(2);
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const mk = (B) => async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
async function setup(B, phone) {
  const j = mk(B);
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Live Tester', phone, email: `live${phone}@example.com`, password: 'live2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const book = async () => {
    const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Live Tester', age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Live Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
    await j(`/api/bookings/${b.d.id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
    await j(`/api/admin/bookings/${b.d.id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '5' + String(Date.now()).slice(-11) } });
    return b.d.id;
  };
  return { j, owner, c, book };
}
const tokenOf = (path) => path.split('/').pop();

(async () => {
  // ---------- server A: normal 20-minute window ----------
  const a = await setup(A, '9871111111');
  const id = await a.book();
  let r = await a.j(`/api/bookings/${id}`, { c: a.c });
  const tok = tokenOf(r.d.live.path);
  ok(/^[a-f0-9]{32}$/.test(tok) && r.d.live.leadMin === 20, 'each booking has its own 128-bit live link', r.d.live);
  r = await a.j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: a.owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  ok(r.d.live.state === 'scheduled' && !r.d.live.sentAt, 'pickup 3 h away: link is "scheduled" and not auto-sent yet', r.d.live);
  r = await a.j(`/api/live/${tok}`);
  ok(r.s === 200 && r.d.state === 'scheduled' && !('last' in r.d) && r.d.vehicle.number === 'DL1CAB1234', 'public link before window: no location shown, start time given', r.d);
  const pub = JSON.stringify(r.d);
  ok(!/Live Tester|9871111111|live9871111111|ABCPE/.test(pub), 'public link exposes no customer name, mobile, email or ID');
  ok(Math.abs(Date.parse(r.d.activeFrom) - (Date.parse(r.d.pickupAt) - 20 * 60000)) < 1000, 'active from exactly 20 min before pickup');
  r = await a.j('/api/live/0123456789abcdef0123456789abcdef'); ok(r.s === 404, 'unknown link → not valid');
  r = await a.j('/api/live/abc'); ok(r.s === 404, 'malformed link → not valid');

  // trip starts early → link becomes active and is sent automatically
  r = await a.j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: a.owner, body: { status: 'on_trip' } });
  await new Promise((res) => setTimeout(res, 600));
  await fetch(`${A}/gps/osmand?id=dzire01&lat=28.6320&lon=77.2180&timestamp=${Math.floor(Date.now() / 1000)}&speed=15&bearing=120`);
  r = await a.j(`/api/live/${tok}`);
  ok(r.d.state === 'active' && r.d.last && r.d.eta?.to === 'drop' && r.d.live, 'trip started: link active, shows live cab + ETA to drop', r.d);
  r = await a.j(`/api/bookings/${id}`, { c: a.c });
  ok(r.d.live.sentAt && r.d.events.some((e) => e.type === 'live_link'), 'link auto-sent when trip started (logged in timeline)', r.d.live);
  r = await a.j(`/api/admin/bookings/${id}/send-live`, { method: 'POST', t: a.owner, body: {} });
  ok(r.s === 200 && r.d.recipients >= 3 && r.d.url.endsWith('/#/live/' + tok), 'owner can resend: customer + owner phone + emails', r.d);
  r = await a.j(`/api/admin/bookings/${id}/send-live`, { method: 'POST', c: a.c, body: {} }); ok(r.s === 401, 'customer cannot trigger mass send');

  // trip completed → link inactive
  await a.j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: a.owner, body: { status: 'completed' } });
  r = await a.j(`/api/live/${tok}`);
  ok(r.d.state === 'ended' && !('last' in r.d) && !('trail' in r.d), 'trip completed: link inactive, no location', r.d);
  r = await a.j(`/api/admin/bookings/${id}/send-live`, { method: 'POST', t: a.owner, body: {} }); ok(r.s === 400, 'cannot resend after the trip ended');

  // next ride gets a new link
  const id2 = await a.book();
  r = await a.j(`/api/bookings/${id2}`, { c: a.c });
  ok(tokenOf(r.d.live.path) !== tok, 'next ride gets its own new link');
  await a.j(`/api/bookings/${id2}/cancel`, { method: 'POST', c: a.c, body: {} });
  r = await a.j(`/api/live/${tokenOf(r.d.live.path)}`); ok(r.d.state === 'cancelled' && !('last' in r.d), 'cancelled ride: link inactive');

  // ---------- server B: window = 200 min, so a ride 3 h away is inside it ----------
  const b = await setup(Bsrv, '9872222222');
  const bid = await b.book();
  r = await b.j(`/api/bookings/${bid}`, { c: b.c });
  ok(r.d.live.state === 'active' || r.d.live.state === 'scheduled', 'booking created');
  r = await b.j(`/api/admin/bookings/${bid}/status`, { method: 'POST', t: b.owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await new Promise((res) => setTimeout(res, 800));
  r = await b.j(`/api/bookings/${bid}`, { c: b.c });
  ok(r.d.live.state === 'active' && r.d.live.sentAt, 'cab assigned inside the window: link active and auto-sent immediately', r.d.live);
  const log = fs.readFileSync(logB, 'utf8');
  ok(/\[SMS:console\] \+919872222222: .*track your cab live/.test(log) && /\[WHATSAPP:console\] \+919872222222:/.test(log) && /\[WHATSAPP:console\] \+919599054417:/.test(log),
    'SMS + WhatsApp went to customer and owner (console mode, no gateway configured)');
  ok(/#\/live\/[a-f0-9]{32}/.test(log), 'message contains the live link');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
