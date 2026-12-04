// Cancellation refund: flat fee kept, rest refunded to source, refund note + email.
// Usage: node refund-test.js <baseUrl> <mockPort>
// Server started with RAZORPAY_* keys + RAZORPAY_API_URL=http://localhost:<mockPort> so the Razorpay refund path runs.
const http = require('http');
const B = process.argv[2], MOCK = Number(process.argv[3]);
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  const txt = await r.text(); let d; try { d = JSON.parse(txt); } catch { d = txt; }
  return { s: r.status, d };
};
const tomorrow10 = () => { const dd = new Date(Date.now() + 330 * 60000 + 864e5).toISOString().slice(0, 10); return `${dd}T10:00:00+05:30`; };
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };
const NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };
const pax = [{ title: 'Mr', name: 'Test Person', age: 30, gender: 'M' }];
const signup = async (name, phone, email) => {
  let r = await j('/api/auth/register', { method: 'POST', body: { name, phone, email, password: 'test2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  return r.d.token;
};
const makeBooking = async (c) => {
  const r = await j('/api/bookings', { method: 'POST', c, body: { from: CP, to: NOIDA, tripType: 'oneway', pickupAt: tomorrow10(), passengers: pax, luggage: {}, customer: { idType: 'pan', idNumber: 'ABCPE1234F' } } });
  await j(`/api/bookings/${r.d.id}/otp/verify`, { method: 'POST', c, body: { code: r.d.otp?.devOtp } });
  return r.d.id;
};

(async () => {
  const mock = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.method === 'POST' && /^\/v1\/payments\/.+\/refund$/.test(req.url)) {
        const o = JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'rfnd_' + Math.random().toString(16).slice(2, 10), status: 'processed', amount: o.amount }));
      } else { res.writeHead(404); res.end('{}'); }
    });
  });
  await new Promise((r) => mock.listen(MOCK, r));

  let r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } });
  const owner = r.d.token;
  const cust = await signup('Refund Tester', '9600000001', 'refund@example.com');
  const fee = 49;

  // A) Unpaid booking: free cancellation, no refund, no note
  const id1 = await makeBooking(cust);
  r = await j(`/api/bookings/${id1}/cancel`, { method: 'POST', c: cust, body: {} });
  ok(r.s === 200 && r.d.status === 'cancelled' && r.d.refund === null, 'unpaid booking cancels with no fee/refund', r.d);
  r = await j(`/api/bookings/${id1}/refund-note`, { c: cust });
  ok(r.s === 400, 'no refund note for an unpaid cancellation');

  // B) UPI-paid booking: fee kept, rest refunded manually, note generated + downloadable
  const id2 = await makeBooking(cust);
  const bk2 = await j(`/api/bookings/${id2}`, { c: cust }); const total2 = bk2.d.total;
  await j(`/api/admin/bookings/${id2}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI to shubhcollection@ybl', ref: 'UPITXN0001' } });
  r = await j(`/api/bookings/${id2}/cancel`, { method: 'POST', c: cust, body: {} });
  ok(r.s === 200 && r.d.refund && r.d.refund.status === 'manual' && r.d.refund.fee === fee && r.d.refund.amount === total2 - fee && /^SHT\/REF\//.test(r.d.refund.no || ''), 'UPI-paid cancel: ₹49 fee kept, rest refunded manually, note issued', r.d.refund);
  r = await j(`/api/bookings/${id2}/refund-note`, { c: cust });
  ok(r.s === 200 && typeof r.d === 'string' && /Refund note/.test(r.d) && r.d.includes(id2), 'refund note downloads as HTML for the booking', (r.d || '').slice(0, 60));
  r = await j(`/api/bookings/${id2}`, { c: cust });
  ok(r.d.status === 'cancelled' && r.d.refund?.status === 'manual', 'booking shows refund details after cancel', r.d.refund);

  // C) Razorpay-paid booking: auto-refund to source
  const id3 = await makeBooking(cust);
  await j(`/api/admin/bookings/${id3}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'Razorpay', ref: 'pay_rzlive1' } });
  r = await j(`/api/bookings/${id3}/cancel`, { method: 'POST', c: cust, body: {} });
  ok(r.s === 200 && r.d.refund && r.d.refund.status === 'refunded' && /^rfnd_/.test(r.d.refund.ref || '') && r.d.refund.mode === 'Razorpay (source account)', 'Razorpay-paid cancel: auto-refunded to source with a refund id', r.d.refund);

  // D) Cannot cancel a completed/on-trip booking (guard intact)
  r = await j(`/api/bookings/${id2}/cancel`, { method: 'POST', c: cust, body: {} });
  ok(r.s === 400, 'already-cancelled booking cannot be cancelled again');

  mock.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
