// Razorpay payment gateway: create an order for a booking, verify the client callback, and handle the webhook.
// On a verified payment the booking is confirmed and invoiced via confirmPayment() – no manual UTR.
// Enabled only when RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET are set; otherwise every route replies 503 and the
// UPI-QR + UTR flow stays in charge. Webhook signature uses the raw request body (captured in index.js).
const crypto = require('crypto');

function register(app, deps) {
  const { cfg, authBooking, getBooking, confirmPayment, logEvent, bad, HttpError, wrap, rateLimit } = deps;
  const rz = cfg.razorpay;
  const enabled = () => !!(rz.keyId && rz.keySecret);

  // Constant-time compare of two hex strings.
  const sigEq = (a, b) => {
    const x = Buffer.from(String(a), 'utf8'), y = Buffer.from(String(b), 'utf8');
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  const payableBooking = (b) => {
    if (!['payment_pending', 'payment_review'].includes(b.status)) throw bad('Payment is not pending for this booking');
    const paise = Math.round(Number(b.total) * 100);
    if (!(paise >= 100)) throw bad('Invalid amount for online payment');
    return paise;
  };

  // 1) Create a Razorpay order for the booking. The customer's browser opens Checkout with the returned order id.
  app.post('/api/bookings/:id/razorpay/order', wrap(async (req, res) => {
    if (!enabled()) throw new HttpError(503, 'Online payment is not available');
    const b = authBooking(req);
    if (b.payment_status === 'paid') return res.json({ alreadyPaid: true, status: b.status });
    const amount = payableBooking(b);
    const auth = Buffer.from(`${rz.keyId}:${rz.keySecret}`).toString('base64');
    const r = await fetch(`${rz.apiUrl}/v1/orders`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, currency: 'INR', receipt: b.id, notes: { bookingId: b.id }, payment_capture: 1 }),
      signal: AbortSignal.timeout(15000),
    });
    const order = await r.json().catch(() => ({}));
    if (!r.ok || !order.id) { console.error('[razorpay] order failed', r.status, order); throw bad('Could not start the payment. Please try the UPI QR instead.'); }
    logEvent(b.id, 'payment', `Razorpay order ${order.id} created (₹${(amount / 100).toFixed(2)})`, 'customer');
    res.json({ orderId: order.id, amount, currency: 'INR', keyId: rz.keyId, name: cfg.business.name, bookingId: b.id });
  }));

  // 2) Client callback after Checkout success. Signature = HMAC_SHA256(order_id|payment_id, keySecret).
  //    This drives the page's auto-advance; the webhook (below) is the authoritative confirmation.
  app.post('/api/bookings/:id/razorpay/verify', wrap(async (req, res) => {
    if (!enabled()) throw new HttpError(503, 'Online payment is not available');
    const b = authBooking(req);
    if (b.payment_status === 'paid') return res.json({ ok: true, status: b.status, invoiceNo: b.invoice_no });
    const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = req.body || {};
    if (!oid || !pid || !sig) throw bad('Missing payment confirmation');
    const expected = crypto.createHmac('sha256', rz.keySecret).update(`${oid}|${pid}`).digest('hex');
    if (!sigEq(expected, sig)) { logEvent(b.id, 'payment_rejected', `Razorpay signature mismatch for payment ${pid}`, 'customer'); throw bad('Payment could not be verified'); }
    const inv = confirmPayment(getBooking(b.id), 'Razorpay', String(pid).toUpperCase(), 'Razorpay');
    res.json({ ok: true, status: 'confirmed', invoiceNo: inv });
  }));

  // 3) Webhook (payment.captured / order.paid). Authoritative: confirms even if the customer closed the browser.
  //    Signature = HMAC_SHA256(rawBody, webhookSecret). Always replies 200 after a valid signature so Razorpay stops retrying.
  app.post('/api/razorpay/webhook', (req, res) => {
    if (!enabled() || !rz.webhookSecret) return res.status(503).end();
    rateLimit('rzwh:' + req.ip, 120, 60000);
    const sig = req.get('X-Razorpay-Signature') || '';
    const expected = crypto.createHmac('sha256', rz.webhookSecret).update(req.rawBody || Buffer.from('')).digest('hex');
    if (!sigEq(expected, sig)) return res.status(400).json({ error: 'bad signature' });
    let body = req.body;
    if (!body || typeof body !== 'object') { try { body = JSON.parse(req.rawBody.toString('utf8')); } catch { body = {}; } }
    const event = body.event;
    if (event === 'payment.captured' || event === 'order.paid') {
      const ent = body.payload?.payment?.entity || {};
      const bookingId = ent.notes?.bookingId || body.payload?.order?.entity?.receipt;
      const b = bookingId && (() => { try { return getBooking(bookingId); } catch { return null; } })();
      if (b && b.payment_status !== 'paid') {
        const method = `Razorpay ${ent.method || ''}`.trim();
        confirmPayment(getBooking(b.id), method, String(ent.id || '').toUpperCase() || null, 'Razorpay webhook');
      }
    }
    res.json({ ok: true });
  });
}

// Refund a captured payment to its source (used on cancellation). Returns { id, status } or throws.
async function refund(cfg, paymentId, amountPaise) {
  const rz = cfg.razorpay;
  if (!(rz.keyId && rz.keySecret)) throw new Error('Razorpay not configured');
  const auth = Buffer.from(`${rz.keyId}:${rz.keySecret}`).toString('base64');
  const r = await fetch(`${rz.apiUrl}/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amountPaise, speed: 'normal', notes: { reason: 'Booking cancelled' } }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) { const e = new Error(j.error?.description || `Razorpay refund failed (${r.status})`); e.detail = j; throw e; }
  return { id: j.id, status: j.status }; // status: pending | processed
}

module.exports = { register, refund, enabled: (cfg) => !!(cfg.razorpay.keyId && cfg.razorpay.keySecret) };
