// Razorpay payment gateway: order creation, client-callback signature verify, webhook, and the disabled fallback.
// Usage: node razorpay-test.js <baseUrlWithKeys> <mockPort> <baseUrlNoKeys>
// The app server under <baseUrlWithKeys> is started with:
//   RAZORPAY_KEY_ID=rzp_test_key  RAZORPAY_KEY_SECRET=test_secret  RAZORPAY_WEBHOOK_SECRET=test_whsec
//   RAZORPAY_API_URL=http://localhost:<mockPort>
const crypto = require('crypto');
const http = require('http');
const B = process.argv[2], MOCK = Number(process.argv[3]), NB = process.argv[4];
const KEY_SECRET = 'test_secret', WH_SECRET = 'test_whsec';
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!c) fails++; };
const j = async (base, p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.headers || {}) };
  const r = await fetch(base + p, { method: o.method || 'GET', headers: h, body: o.body !== undefined ? (typeof o.body === 'string' ? o.body : JSON.stringify(o.body)) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const tomorrow10 = () => { const d = new Date(Date.now() + 330 * 60000 + 864e5).toISOString().slice(0, 10); return `${d}T10:00:00+05:30`; };
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };
const NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };
const pax = [{ title: 'Mr', name: 'Test Person', age: 30, gender: 'M' }];

const signup = async (base, name, phone, email) => {
  let r = await j(base, '/api/auth/register', { method: 'POST', body: { name, phone, email, password: 'test2026x' } });
  r = await j(base, '/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  return r.d.token;
};
const makeBooking = async (base, c) => {
  const r = await j(base, '/api/bookings', { method: 'POST', c, body: { from: CP, to: NOIDA, tripType: 'oneway', pickupAt: tomorrow10(), passengers: pax, luggage: {}, customer: { idType: 'pan', idNumber: 'ABCPE1234F' } } });
  await j(base, `/api/bookings/${r.d.id}/otp/verify`, { method: 'POST', c, body: { code: r.d.otp?.devOtp } });
  return r.d.id;
};

(async () => {
  // Mock Razorpay Orders API
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/orders') {
        const o = JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'order_' + crypto.randomBytes(6).toString('hex'), amount: o.amount, currency: 'INR', receipt: o.receipt, notes: o.notes, status: 'created' }));
      } else { res.writeHead(404); res.end('{}'); }
    });
  });
  await new Promise((r) => mock.listen(MOCK, r));

  // --- config ---
  let r = await j(B, '/api/config');
  ok(r.d.razorpay?.enabled === true && r.d.razorpay.keyId === 'rzp_test_key', 'config exposes razorpay.enabled + keyId (secret never exposed)', r.d.razorpay);
  ok(r.d.razorpay && r.d.razorpay.keySecret === undefined, 'key secret is not in /api/config');

  const cust = await signup(B, 'Pay Tester', '9700000001', 'pay@example.com');

  // --- order + client verify (happy path) ---
  const id1 = await makeBooking(B, cust);
  const bk = await j(B, `/api/bookings/${id1}`, { c: cust });
  const total = bk.d.total;
  r = await j(B, `/api/bookings/${id1}/razorpay/order`, { method: 'POST', c: cust });
  ok(r.s === 200 && r.d.orderId && r.d.amount === Math.round(total * 100) && r.d.keyId === 'rzp_test_key', 'order created with amount in paise = total × 100', r.d);
  const oid = r.d.orderId, pid = 'pay_' + crypto.randomBytes(6).toString('hex');
  const goodSig = crypto.createHmac('sha256', KEY_SECRET).update(`${oid}|${pid}`).digest('hex');

  r = await j(B, `/api/bookings/${id1}/razorpay/verify`, { method: 'POST', c: cust, body: { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: 'deadbeef' } });
  ok(r.s === 400, 'verify rejects a bad signature');
  r = await j(B, `/api/bookings/${id1}/razorpay/verify`, { method: 'POST', c: cust, body: { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: goodSig } });
  ok(r.s === 200 && r.d.status === 'confirmed' && /^SHT\//.test(r.d.invoiceNo || ''), 'valid signature → booking confirmed + invoice issued (auto-advance)', r.d);
  r = await j(B, `/api/bookings/${id1}`, { c: cust });
  ok(r.d.status === 'confirmed' && r.d.payment?.status === 'paid', 'booking now confirmed + paid', { s: r.d.status, p: r.d.payment?.status });
  const inv1 = r.d.invoiceNo;
  r = await j(B, `/api/bookings/${id1}/razorpay/verify`, { method: 'POST', c: cust, body: { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: goodSig } });
  ok(r.s === 200 && r.d.invoiceNo === inv1, 'verify is idempotent (no second invoice)', r.d);

  // --- webhook (authoritative) ---
  const id2 = await makeBooking(B, cust);
  await j(B, `/api/bookings/${id2}/razorpay/order`, { method: 'POST', c: cust });
  const whBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh1', method: 'upi', notes: { bookingId: id2 } } } } });
  const whSig = crypto.createHmac('sha256', WH_SECRET).update(whBody).digest('hex');
  r = await j(B, '/api/razorpay/webhook', { method: 'POST', body: whBody, headers: { 'X-Razorpay-Signature': 'wrong' } });
  ok(r.s === 400, 'webhook rejects a bad signature');
  r = await j(B, `/api/bookings/${id2}`, { c: cust });
  ok(r.d.status !== 'confirmed', 'booking still unconfirmed after bad-signature webhook', { s: r.d.status });
  r = await j(B, '/api/razorpay/webhook', { method: 'POST', body: whBody, headers: { 'X-Razorpay-Signature': whSig } });
  ok(r.s === 200 && r.d.ok, 'webhook with valid signature accepted');
  r = await j(B, `/api/bookings/${id2}`, { c: cust });
  ok(r.d.status === 'confirmed' && r.d.payment?.status === 'paid', 'webhook confirmed + paid the booking', { s: r.d.status, p: r.d.payment?.status });

  // --- disabled (no keys) server falls back ---
  if (NB) {
    r = await j(NB, '/api/config');
    ok(r.d.razorpay?.enabled === false, 'gateway disabled when keys unset');
    const c2 = await signup(NB, 'No GW', '9700000002', 'nogw@example.com');
    const id3 = await makeBooking(NB, c2);
    r = await j(NB, `/api/bookings/${id3}/razorpay/order`, { method: 'POST', c: c2 });
    ok(r.s === 503, 'order endpoint returns 503 when gateway disabled', { s: r.s });
    r = await j(NB, '/api/razorpay/webhook', { method: 'POST', body: '{}', headers: { 'X-Razorpay-Signature': 'x' } });
    ok(r.s === 503, 'webhook returns 503 when gateway disabled', { s: r.s });
  }

  mock.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
