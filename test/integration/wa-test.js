// WhatsApp-first messaging with a mock Meta Graph API.
// Usage: node wa-test.js <appUrl> <mockPort> <appLog>   (app started with WHATSAPP_GRAPH_URL=http://localhost:<mockPort>)
const http = require('http'), fs = require('fs');
const [B, mockPort, appLog] = process.argv.slice(2);
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const calls = [];
const FAIL_FOR = '919874444444'; // Meta rejects this number → SMS fallback expected
http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => (body += d)); req.on('end', () => {
    const j = JSON.parse(body || '{}'); calls.push({ url: req.url, auth: req.headers.authorization, body: j });
    if (j.to === FAIL_FOR) { res.writeHead(400); res.end('{"error":{"message":"not a WhatsApp user"}}'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"messages":[{"id":"wamid.test"}]}');
  });
}).listen(Number(mockPort));
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  // ---- OTP goes by WhatsApp (authentication template), no SMS ----
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Wa Tester', phone: '9875555555', email: 'wa@example.com', password: 'wa2026xx' } });
  const otp = r.d.otp?.devOtp;
  await wait(300);
  const otpCall = calls.find((c) => c.body.to === '919875555555' && c.body.template?.name === 'booking_otp');
  ok(otpCall && otpCall.url === '/v21.0/PHONEID123/messages' && otpCall.auth === 'Bearer test-token', 'OTP sent via Meta Cloud API to the right number/phone-ID with the token', otpCall);
  ok(otpCall?.body.template.components[0].parameters[0].text === otp && otpCall.body.template.components[1].sub_type === 'url', 'OTP template has the code + copy-code button');
  ok(!new RegExp(`\\[SMS:console\\] \\+919875555555: ${otp}`).test(fs.readFileSync(appLog, 'utf8')), 'no SMS sent when WhatsApp delivered');
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: otp } });
  const c = r.d.token;

  // ---- live link via WhatsApp template ----
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Wa Tester', age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Wa Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '577777777777' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await wait(800);
  const live = calls.filter((x) => x.body.template?.name === 'live_tracking_link');
  ok(live.some((x) => x.body.to === '919875555555') && live.some((x) => x.body.to === '919599054417'), 'live link WhatsApp template sent to customer and owner', live.map((x) => x.body.to));
  const p = live[0]?.body.template.components[0].parameters.map((x) => x.text) || [];
  ok(p.length === 4 && p[0] === id && /DL1CAB1234/.test(p[1]) && /Connaught Place/.test(p[2]) && /#\/live\/[a-f0-9]{32}$/.test(p[3]), 'template variables: booking, cab, pickup, link', p);
  r = await j(`/api/bookings/${id}`, { c });
  ok(r.d.events.some((e) => e.type === 'live_link' && /by whatsapp/.test(e.message)), 'timeline says "sent by whatsapp"', r.d.events.filter((e) => e.type === 'live_link'));

  // ---- WhatsApp failure → SMS fallback ----
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'No Wa', phone: '9874444444', email: 'nowa@example.com', password: 'nowa2026x' } });
  await wait(500);
  ok(new RegExp(`\\[SMS:console\\] \\+919874444444: ${r.d.otp?.devOtp}`).test(fs.readFileSync(appLog, 'utf8')), 'number not on WhatsApp → OTP falls back to SMS');

  // ---- free one-tap WhatsApp list for the owner ----
  r = await j('/api/admin/live-due', { t: owner });
  const due = r.d.rides.find((x) => x.id === id);
  ok(r.d.whatsapp === 'meta' && due && due.recipients.some((x) => x.who === 'customer' && x.phone === '9875555555') && due.text.includes('/#/live/'), 'live-due lists the ride with customer number + message', r.d);
  r = await j(`/api/admin/bookings/${id}/live-message`, { t: owner }); ok(r.s === 200 && r.d.recipients.length >= 1, 'live-message for the WhatsApp button');
  r = await j(`/api/admin/bookings/${id}/whatsapp-shared`, { method: 'POST', t: owner, body: { to: 'customer' } }); ok(r.s === 200, 'owner marks it shared');
  r = await j('/api/admin/live-due', { t: owner }); ok(!r.d.rides.some((x) => x.id === id), 'ride leaves the "to send" list after sharing');
  r = await j('/api/admin/live-due', { c }); ok(r.s === 401, 'customers cannot see the due list');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
