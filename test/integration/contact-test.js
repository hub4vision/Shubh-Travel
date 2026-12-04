// Contact form + booking-lifecycle notifications (owner + customer). Everything logs to console in tests.
// Usage: node contact-test.js <baseUrl> <logPath>
const fs = require('fs');
const B = process.argv[2], LOG = process.argv[3];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = () => { try { return fs.readFileSync(LOG, 'utf8'); } catch { return ''; } };
const tomorrow10 = () => { const d = new Date(Date.now() + 330 * 60000 + 864e5).toISOString().slice(0, 10); return `${d}T10:00:00+05:30`; };
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };
const NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };
const pax = [{ title: 'Mr', name: 'Test Person', age: 30, gender: 'M' }];
const signup = async (name, phone, email) => {
  let r = await j('/api/auth/register', { method: 'POST', body: { name, phone, email, password: 'test2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  return r.d.token;
};

(async () => {
  // --- contact form ---
  let r = await j('/api/contact', { method: 'POST', body: { name: 'Asha', message: 'hi' } });
  ok(r.s === 400, 'contact rejected without a phone or email to reply to');
  r = await j('/api/contact', { method: 'POST', body: { name: 'A', phone: '9810000000', message: 'Need a cab to Agra tomorrow' } });
  ok(r.s === 400, 'contact rejected with too-short a name');
  r = await j('/api/contact', { method: 'POST', body: { name: 'Asha Rao', email: 'asha@example.com', phone: '9810000000', message: 'Need a cab to Agra tomorrow morning.' } });
  ok(r.s === 200 && r.d.ok, 'contact accepted with valid details', r.d);
  await wait(400);
  ok(/Website enquiry from Asha Rao/.test(log()), 'owner notified of the website enquiry');

  // --- booking confirmed → customer + owner notified ---
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  const cust = await signup('Confirm Tester', '9820000001', 'confirm@example.com');
  const bk = await j('/api/bookings', { method: 'POST', c: cust, body: { from: CP, to: NOIDA, tripType: 'oneway', pickupAt: tomorrow10(), passengers: pax, luggage: {}, customer: { idType: 'pan', idNumber: 'ABCPE1234F' } } });
  await j(`/api/bookings/${bk.d.id}/otp/verify`, { method: 'POST', c: cust, body: { code: bk.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${bk.d.id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: 'UPITXNCONF1' } });
  await wait(400);
  const L = log();
  ok(new RegExp(`Booking confirmed . ${bk.d.id}`).test(L) || L.includes(`booking ${bk.d.id} is confirmed`), 'customer notified the booking is confirmed');
  ok(new RegExp(`New confirmed booking ${bk.d.id}`).test(L), 'owner notified of the new confirmed booking');
  ok(L.includes('contact.shubhtravel@gmail.com'), 'owner email is contact.shubhtravel@gmail.com');

  // --- cancellation → owner notified ---
  const id2 = (await (async () => { const b2 = await j('/api/bookings', { method: 'POST', c: cust, body: { from: CP, to: NOIDA, tripType: 'oneway', pickupAt: tomorrow10(), passengers: pax, luggage: {}, customer: { idType: 'pan', idNumber: 'ABCPE1234F' } } }); await j(`/api/bookings/${b2.d.id}/otp/verify`, { method: 'POST', c: cust, body: { code: b2.d.otp?.devOtp } }); return b2.d.id; })());
  await j(`/api/bookings/${id2}/cancel`, { method: 'POST', c: cust, body: {} });
  await wait(400);
  ok(new RegExp(`Booking cancelled ${id2}`).test(log()), 'owner notified of the cancellation');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
