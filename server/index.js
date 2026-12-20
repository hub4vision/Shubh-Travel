process.env.TZ = process.env.TZ || 'Asia/Kolkata'; // all fare/time rules are IST
const path = require('path');
const fs = require('fs');
const express = require('express');
const QRCode = require('qrcode');
const cfg = require('./config');
const { db, dataDir, nextCounter, tx } = require('./db');
const fareEngine = require('./fareengine');
const geo = require('./geo');
const V = require('./validate');
const sec = require('./security');
const { sendOtp, sendSms, sendEmail, sendWhatsApp, sendWhatsAppText, sendToPhone, whatsappMode } = require('./notify');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  if (cfg.publicUrl && cfg.redirectHosts.includes(req.hostname) && (req.method === 'GET' || req.method === 'HEAD') && !/^\/(api|gps)\//.test(req.path)) {
    return res.redirect(301, cfg.publicUrl + req.originalUrl);
  }
  next();
});
app.use(require('compression')({ threshold: 1024 }));   // gzip text responses (HTML, JS, CSS, JSON)
app.use(express.json({ limit: '4mb', verify: (req, _res, buf) => { req.rawBody = buf; } })); // rawBody kept for the Razorpay webhook signature
// Content-Security-Policy: scripts only from this site + the SRI-pinned Leaflet on unpkg; no inline scripts.
const CSP = [
  "default-src 'self'", "script-src 'self' https://unpkg.com https://checkout.razorpay.com", "style-src 'self' 'unsafe-inline' https://unpkg.com",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://unpkg.com https://*.razorpay.com", "connect-src 'self' https://*.razorpay.com", "font-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self' https://*.razorpay.com", "frame-src 'self' https://*.razorpay.com", "frame-ancestors 'self'", "worker-src 'self'", "manifest-src 'self'",
].join('; ');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': CSP, 'Permissions-Policy': 'camera=(), microphone=(self), payment=(self "https://checkout.razorpay.com"), geolocation=(self)',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Under-construction gate. Public sees a "launching soon" page; /api and /gps keep working; the owner
// bypasses with ?preview=<previewKey> (sets a cookie). A self-clearing service worker drops any cached app.
function maintenancePage() {
  const b = cfg.business;
  const tel = (b.officePhone || b.phone).replace(/[^+\d]/g, '');
  const wa = String(b.phone).replace(/\D/g, '');   // "WhatsApp us" on the launching-soon page → owner's answered mobile
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${b.name} — Launching soon</title><meta name="robots" content="noindex">
<style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:linear-gradient(160deg,#4f2fd6,#3b1fd1 60%,#2a1596);color:#fff;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
.box{max-width:560px;text-align:center}.logo{font-size:1.5rem;font-weight:800;letter-spacing:.3px;margin-bottom:28px}.logo b{color:#ffcf3f}
h1{font-size:2rem;margin:0 0 12px;line-height:1.2}p{font-size:1.05rem;opacity:.92;margin:0 0 10px}.muted{opacity:.7;font-size:.95rem;margin-top:22px}
.btns{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:26px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:13px 22px;border-radius:12px;font-weight:700;text-decoration:none;font-size:1rem}
.btn-call{background:#ffcf3f;color:#2a1596}.btn-wa{background:#25d366;color:#fff}.spin{width:46px;height:46px;border:4px solid #ffffff44;border-top-color:#ffcf3f;border-radius:50%;margin:0 auto 24px;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}</style></head>
<body><div class="box"><div class="logo">🚖 Shubh-<b>Travel</b></div><div class="spin"></div>
<h1>We're launching soon</h1>
<p>Our GPS-tracked cab booking site is getting its finishing touches. Bookings open here very shortly.</p>
<p>Need a cab now? Call or WhatsApp us — we're happy to help.</p>
<div class="btns"><a class="btn btn-call" href="tel:${tel}">📞 Call ${b.officePhone || b.phone}</a>
<a class="btn btn-wa" href="https://wa.me/${wa}?text=${encodeURIComponent('Hi ' + b.name + ', I want to book a cab.')}">💬 WhatsApp</a></div>
<p class="muted">${b.name} is a brand of ${b.legalName || 'Shubh Collection'}, ${b.serviceArea}.</p></div></body></html>`;
}
app.use((req, res, next) => {
  if (!cfg.maintenance) return next();
  if (/^\/(api|gps)\//.test(req.path)) return next();            // APIs + device endpoints keep working
  if (req.query.preview === cfg.previewKey) {                     // owner preview: set cookie and let the real app load
    res.setHeader('Set-Cookie', `st_preview=${cfg.previewKey}; Path=/; Max-Age=604800; SameSite=Lax`);
    return next();
  }
  if ((req.headers.cookie || '').split(';').some((c) => c.trim() === 'st_preview=' + cfg.previewKey)) return next();
  if (req.path === '/sw.js') {                                    // replace the cached app's worker with one that clears caches
    return res.type('application/javascript').set('Cache-Control', 'no-store').send(
      "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.map(c=>caches.delete(c)))).then(()=>self.clients.claim()))});");
  }
  if (req.method === 'GET') return res.status(503).type('html').set('Cache-Control', 'no-store').send(maintenancePage());
  next();
});

// ---------- helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const nowIso = () => new Date().toISOString();

const hits = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Too many requests. Please wait a few minutes and try again.');
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
}

function logEvent(id, type, message, actor = null) {
  db.prepare('INSERT INTO booking_events(booking_id, type, message, actor) VALUES (?,?,?,?)').run(id, type, message || null, actor);
}
function audit(req, action, detail = null, actor = req.admin?.username || '-') {
  db.prepare('INSERT INTO audit_log(actor, action, detail, ip) VALUES (?,?,?,?)').run(actor, action, detail && String(detail).slice(0, 300), req.ip || null);
}

const STATUS_LABELS = {
  otp_pending: 'Awaiting OTP verification', payment_pending: 'Awaiting payment', payment_review: 'Payment under verification',
  confirmed: 'Confirmed', assigned: 'Cab & driver assigned', on_trip: 'Trip in progress', completed: 'Trip completed', cancelled: 'Cancelled',
};

// GST state codes (first 2 digits of a GSTIN)
const GST_STATES = { '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar',
  '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha',
  '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala',
  '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh' };
const supplierState = () => GST_STATES[String(cfg.business.gstin).slice(0, 2)] || 'Delhi';
// State where the passenger boards (pickup is always inside Delhi NCR)
function pickupState(b) {
  const n = String(b.pickup_name || '');
  if (/noida|ghaziabad|indirapuram|vaishali|kaushambi|meerut|jewar|hapur|bulandshahr|gaur city|crossing republik/i.test(n)) return 'Uttar Pradesh';
  if (/gurugram|gurgaon|faridabad|manesar|sonipat|sonepat|ballabgarh|bahadurgarh|palwal|rewari|panipat|jhajjar/i.test(n)) return 'Haryana';
  if (/alwar|bhiwadi|neemrana/i.test(n)) return 'Rajasthan';
  return 'Delhi';
}
// GST place of supply for passenger transport: a GST-registered company → the company's state (from its GSTIN);
// an individual → the state where the passenger boards. Same state as ours → CGST + SGST, else IGST. (CA to confirm.)
function placeOfSupply(b, company) {
  const state = company?.gstin && GST_STATES[company.gstin.slice(0, 2)] ? GST_STATES[company.gstin.slice(0, 2)] : pickupState(b);
  return { state, inter: state !== supplierState() };
}
// SAC (service code) shown on the invoice. CA to confirm the codes for your registration.
const sacFor = (b) => (b.trip_type === 'rental'
  ? { code: '996601', desc: 'Rental services of road vehicles (car) with operator' }
  : { code: '996412', desc: 'Taxi services including radio-taxi & other similar services' });

function serialize(b, { admin = false } = {}) {
  const v = b.vehicle_id ? db.prepare('SELECT * FROM vehicles WHERE id = ?').get(b.vehicle_id) : null;
  const out = {
    id: b.id, status: b.status, statusLabel: STATUS_LABELS[b.status] || b.status, source: b.source, createdAt: b.created_at,
    pickup: { name: b.pickup_name, lat: b.pickup_lat, lng: b.pickup_lng },
    drop: { name: b.drop_name, lat: b.drop_lat, lng: b.drop_lng },
    airport: !!b.airport, pickupAt: b.pickup_at, tripType: b.trip_type, days: b.days, carType: b.car_type,
    distanceKm: b.distance_km, durationMin: b.duration_min, routeSource: b.route_source,
    route: J(b.route_json, null), fare: J(b.fare_json, {}), total: b.total,
    customer: {
      name: b.customer_name,
      phone: admin ? b.phone : b.phone.replace(/^(\d{2})\d{4}/, '$1XXXX'),
      email: admin ? b.email : b.email.replace(/^(.{2}).*(@.*)$/, '$1***$2'),
      idType: b.id_type, idLabel: V.ID_TYPES[b.id_type]?.label, idMasked: b.id_masked,
      idFormatValid: !!b.id_format_valid, idVerified: !!b.id_verified, hasIdDoc: !!b.id_doc,
    },
    passengers: J(b.passengers_json, []), luggage: J(b.luggage_json, {}), notes: b.notes,
    otpVerifiedAt: b.otp_verified_at,
    payment: { status: b.payment_status, method: b.payment_method, ref: b.payment_ref, paidAt: b.paid_at },
    vehicle: v ? { number: v.number, model: v.model, color: v.color, driverName: v.driver_name, driverPhone: v.driver_phone } : null,
    ...(admin ? { settlement: { payout: b.driver_payout, payMode: b.pay_mode || null, settledAt: b.driver_settled_at || null } } : {}),
    tripStartedAt: b.trip_started_at, tripEndedAt: b.trip_ended_at,
    invoiceNo: b.invoice_no, invoiceAt: b.invoice_at,
    cancelledAt: b.cancelled_at,
    refund: b.refund_status && b.refund_status !== 'none' ? { status: b.refund_status, amount: b.refund_amount, fee: b.cancellation_fee, mode: b.refund_mode, ref: b.refund_ref, no: b.refund_no, at: b.refund_at, refundedAt: b.refunded_at } : null,
    rental: b.trip_type === 'rental' ? {
      package: b.rental_package, label: J(b.fare_json, {}).packageLabel, km: J(b.fare_json, {}).packageKm, hours: J(b.fare_json, {}).packageHours,
      actualKm: b.actual_km, actualHours: b.actual_hours,
      extras: b.extra_json ? { ...J(b.extra_json, {}), status: b.extra_status, invoiceNo: b.extra_invoice_no, invoiceAt: b.extra_invoice_at } : null,
    } : null,
    billing: b.billing || 'personal',
    live: { path: `/#/live/${ensureShareToken(b)}`, ...liveWindow(b), sentAt: b.live_sent_at, leadMin: cfg.liveLeadMin },
    company: b.company_id ? (({ name, gstin }) => ({ name, gstin }))(db.prepare('SELECT name, gstin FROM companies WHERE id = ?').get(b.company_id) || {}) : null,
    events: db.prepare('SELECT at, type, message, actor FROM booking_events WHERE booking_id = ? ORDER BY id').all(b.id).map((e) => (admin ? e : { at: e.at, type: e.type, message: e.message })),
  };
  if (admin) out.idNumber = (() => { try { return sec.decrypt(b.id_number_enc); } catch { return null; } })();
  return out;
}

// ---------- personal data encryption ----------
// Customer name, mobile, email, passenger list and notes are stored AES-256-GCM encrypted ("enc1:" prefix).
// Lookups (my bookings, login) use keyed HMAC hashes, so the database never holds these values in clear text.
const encPII = (v) => (v == null || v === '' ? v : 'enc1:' + sec.encrypt(String(v)));
const decPII = (v) => { if (typeof v !== 'string' || !v.startsWith('enc1:')) return v; try { return sec.decrypt(v.slice(5)); } catch { return null; } };
const phoneHash = (p) => sec.hmac('phone:' + V.normPhone(p));
const emailHash = (e) => sec.hmac('email:' + String(e || '').trim().toLowerCase());
const PII_COLS = ['customer_name', 'phone', 'email', 'passengers_json', 'notes'];
const hydrate = (b) => b && { ...b, ...Object.fromEntries(PII_COLS.map((c) => [c, decPII(b[c])])) };

// One-time migration: encrypt bookings saved before field encryption existed
for (const r of db.prepare("SELECT * FROM bookings WHERE customer_name NOT LIKE 'enc1:%' OR phone_hash IS NULL").all()) {
  const h = hydrate(r);
  db.prepare('UPDATE bookings SET customer_name=?, phone=?, email=?, passengers_json=?, notes=?, phone_hash=?, email_hash=? WHERE id=?')
    .run(encPII(h.customer_name), encPII(h.phone), encPII(h.email), encPII(h.passengers_json), encPII(h.notes), phoneHash(h.phone), emailHash(h.email), r.id);
}

function getBooking(id) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(String(id || '').toUpperCase());
  if (!b) throw new HttpError(404, 'Booking not found');
  return hydrate(b);
}
// A booking is visible to the office, or to the logged-in customer who made it
// (or whose verified mobile number it was booked under, e.g. a phone booking).
function authBooking(req) {
  const b = getBooking(req.params.id);
  if (isAdmin(req)) return b;
  const c = customerOf(req);
  if (!c) throw new HttpError(401, 'Please log in to view this booking');
  if (b.customer_id === c.id || b.phone_hash === c.phone_hash) return b;
  // A company's admin (travel desk) can see every booking billed to the company
  const m = b.company_id && membershipOf(c);
  if (m && m.role === 'admin' && m.company_id === b.company_id) return b;
  throw new HttpError(403, 'This booking belongs to another account');
}

// ---------- customer accounts ----------
const CUST_TTL = 30 * 864e5;
const loadCustomer = (id) => db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(id));
const signCust = (exp, c) => sec.hmac(`cust:${exp}:${c.id}:${c.password_hash}`);
const custToken = (c) => { const exp = Date.now() + CUST_TTL; return `${exp}.${c.id}.${signCust(exp, c)}`; };
function customerOf(req) {
  if (req.customer !== undefined) return req.customer;
  req.customer = null;
  const [exp, id, sig] = String(req.get('x-customer-token') || '').split('.');
  if (!exp || !id || !sig || !(Number(exp) > Date.now())) return null;
  const c = loadCustomer(id);
  if (c && c.verified && sec.safeEqual(sig, signCust(exp, c))) req.customer = c;
  return req.customer;
}
const requireCustomer = (req, res, next) => (customerOf(req) ? next() : next(new HttpError(401, 'Please log in first')));

// ---------- B2B: company accounts ----------
// An employee belongs to a company when their verified mobile is on the company's member list.
const membershipOf = (c) => c && db.prepare(`SELECT m.id, m.company_id, m.role, co.name AS company_name, co.gstin, co.credit_limit
  FROM company_members m JOIN companies co ON co.id = m.company_id WHERE m.phone_hash = ? AND co.active = 1`).get(c.phone_hash);
const istMonth = (col) => `strftime('%Y-%m', ${col}, '+330 minutes')`;
// Billed amount not yet settled (statement months not marked paid), incl. billed rental extras
const companyUnpaid = (companyId) => db.prepare(`SELECT COALESCE(SUM(total + CASE WHEN extra_status = 'billed' THEN extra_total ELSE 0 END), 0) s FROM bookings
  WHERE company_id = ? AND billing = 'company' AND status <> 'cancelled' AND invoice_no IS NOT NULL
  AND ${istMonth('invoice_at')} NOT IN (SELECT month FROM company_statements WHERE company_id = ? AND paid_at IS NOT NULL)`).get(companyId, companyId).s;
function publicCustomer(c) {
  const m = membershipOf(c);
  return { id: c.id, name: decPII(c.name_enc), phone: decPII(c.phone_enc), email: decPII(c.email_enc), company: m ? { id: m.company_id, name: m.company_name, role: m.role } : null,
    savedId: c.id_enc ? { type: c.id_type, label: V.ID_TYPES[c.id_type]?.label, masked: c.id_masked } : null };
}

// ---------- owner & staff accounts ----------
// "owner" logs in with ADMIN_PASSWORD (env). Staff accounts are created by the owner and stored with scrypt hashes.
// Either can turn on 2-step login (TOTP authenticator app).
const setting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? null;
const setSetting = (k, v) => db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v == null ? null : String(v));

// The owner password is kept only as a scrypt hash in the database. ADMIN_PASSWORD (env) seeds it the first
// time, and setting a *different* ADMIN_PASSWORD on the server later resets it (account recovery).
// After the owner changes the password in the dashboard, the env value is no longer accepted.
(function bootstrapOwnerPassword() {
  const envFp = sec.hmac('owner-env:' + cfg.adminPassword);
  if (!setting('owner_pw_hash') || setting('owner_pw_env') !== envFp) {
    setSetting('owner_pw_hash', sec.hashPassword(cfg.adminPassword));
    setSetting('owner_pw_env', envFp);
  }
}());

function loadAccount(uid) {
  if (uid === 'owner') {
    return { uid, username: 'owner', name: 'Owner', role: 'owner', active: 1, keyMaterial: setting('owner_pw_hash'),
      totp: setting('owner_totp'), totpPending: setting('owner_totp_pending'), totpLast: Number(setting('owner_totp_last') || 0) };
  }
  const s = /^\d+$/.test(String(uid)) ? db.prepare('SELECT * FROM staff WHERE id = ?').get(Number(uid)) : null;
  return s && { uid: String(s.id), id: s.id, username: s.username, name: s.name, role: 'staff', active: s.active, keyMaterial: s.password_hash,
    totp: s.totp_secret, totpPending: s.totp_pending, totpLast: s.totp_last };
}
function saveTotp(acc, { secret, pending, last }) {
  if (acc.role === 'owner') {
    if (secret !== undefined) setSetting('owner_totp', secret);
    if (pending !== undefined) setSetting('owner_totp_pending', pending);
    if (last !== undefined) setSetting('owner_totp_last', last);
  } else {
    if (secret !== undefined) db.prepare('UPDATE staff SET totp_secret = ? WHERE id = ?').run(secret, acc.id);
    if (pending !== undefined) db.prepare('UPDATE staff SET totp_pending = ? WHERE id = ?').run(pending, acc.id);
    if (last !== undefined) db.prepare('UPDATE staff SET totp_last = ? WHERE id = ?').run(last, acc.id);
  }
}

// Session token "<expiry>.<account>.<hmac>": survives restarts, expires in 12 h, and stops working as soon as
// that account's password changes (owner: ADMIN_PASSWORD; staff: password hash) or the staff account is disabled.
const signAdmin = (exp, acc) => sec.hmac(`admin:${exp}:${acc.uid}:${acc.keyMaterial}`);
function isAdmin(req) {
  if (req.admin !== undefined) return !!req.admin;
  req.admin = null;
  const [exp, uid, sig] = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').split('.');
  if (!exp || !uid || !sig || !(Number(exp) > Date.now())) return false;
  const acc = loadAccount(uid);
  if (!acc || !acc.active || !sec.safeEqual(sig, signAdmin(exp, acc))) return false;
  req.admin = { uid: acc.uid, username: acc.username, name: acc.name, role: acc.role };
  return true;
}
const requireAdmin = (req, res, next) => (isAdmin(req) ? next() : next(new HttpError(401, 'Admin login required')));
const requireOwner = (req, res, next) => (!isAdmin(req) ? next(new HttpError(401, 'Admin login required'))
  : req.admin.role !== 'owner' ? next(new HttpError(403, 'Only the owner can do this')) : next());
const who = (req) => req.admin?.username || 'customer';

function parsePlace(p, label) {
  if (!p || !String(p.name || '').trim()) throw bad(`${label} location is required`);
  const lat = Number(p.lat), lng = Number(p.lng);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad(`${label} location has invalid coordinates – pick it from the suggestions or map`);
  return { name: String(p.name).trim().slice(0, 200), lat, lng, airport: !!p.airport || /airport|terminal/i.test(p.name) };
}

function parseTrip(body) {
  if (body.tripType === 'airport') return parseAirportTrip(body);
  const rental = body.tripType === 'rental';
  const from = parsePlace(body.from, 'Pickup');
  // Rentals are local (within NCR) and may end where they started, so a drop point is optional
  const to = rental && !body.to?.name ? { ...from } : parsePlace(body.to, 'Drop');
  if (!rental && geo.haversineKm(from, to) < 0.3) throw bad('Pickup and drop are the same place');
  if (rental && !geo.inNcr(to)) throw bad('Hourly rentals are for use within Delhi NCR. For outstation trips choose Round trip.');
  const rentalPackage = rental ? String(body.rentalPackage || '') : null;
  if (rental && !cfg.rateCard.dzire.rentalPackages.some((p) => p.key === rentalPackage)) throw bad('Choose a rental package');
  if (!geo.inNcr(from)) throw bad(`Pickup must be within ${cfg.business.serviceArea} – we currently serve Delhi NCR only`);
  if (cfg.ncrOnly && !geo.inNcr(to)) throw bad(`Drop must be within ${cfg.business.serviceArea} – outstation trips are not available yet (Delhi NCR only)`);
  const pickupAt = new Date(body.pickupAt);
  if (isNaN(pickupAt)) throw bad('Pickup date & time is required');
  if (pickupAt.getTime() < Date.now() + 30 * 60000) throw bad('Pickup time must be at least 30 minutes from now');
  if (pickupAt.getTime() > Date.now() + 90 * 864e5) throw bad('Bookings can be made up to 90 days in advance');
  const tripType = ['roundtrip', 'rental'].includes(body.tripType) ? body.tripType : 'oneway';
  // Stops between pickup and the final drop (one way / round trip), in the order given
  const rawStops = rental ? [] : (Array.isArray(body.stops) ? body.stops.filter((x) => x && x.name) : []);
  if (rawStops.length > cfg.rateCard.dzire.maxStops) throw bad(`You can add up to ${cfg.rateCard.dzire.maxStops} stops`);
  const stops = rawStops.map((x, i) => parsePlace(x, `Stop ${i + 1}`));
  if (cfg.ncrOnly && stops.some((s) => !geo.inNcr(s))) throw bad(`Every stop must be within ${cfg.business.serviceArea} (Delhi NCR only)`);
  const days = rental ? 1 : Math.min(15, Math.max(1, parseInt(body.days, 10) || 1));
  const lug = body.luggage || {};
  const n = (x) => Math.min(10, Math.max(0, parseInt(x, 10) || 0));
  const luggage = { large: n(lug.large), medium: n(lug.medium), small: n(lug.small), weightKg: Math.min(200, Math.max(0, Number(lug.weightKg) || 0)), description: String(lug.description || '').slice(0, 300) };
  return { from, to, pickupAt, tripType, days, luggage, car: 'dzire', rentalPackage, stops };
}

// Airport transfer: one end is an IGI terminal (coordinates from our config, never from the client), the other a Delhi NCR address.
function parseAirportTrip(body) {
  const ap = cfg.rateCard.dzire.airport;
  const dir = body.airportDir === 'from' ? 'from' : 'to';
  const t = ap.terminals.find((x) => x.key === body.terminal);
  if (!t) throw bad('Choose the airport terminal');
  const city = parsePlace(dir === 'to' ? body.from : body.to, dir === 'to' ? 'Pickup' : 'Drop');
  if (!geo.inNcr(city)) throw bad('Airport transfers are for addresses within Delhi NCR');
  const term = { name: `${t.name} (IGI, New Delhi)`, lat: t.lat, lng: t.lng, airport: true };
  const flight = String(body.flight || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (flight && !/^[A-Z0-9]{2}\d{1,5}[A-Z]?$/.test(flight)) throw bad('Flight number looks wrong – e.g. AI101 or 6E2134');
  const pickupAt = new Date(body.pickupAt);
  if (isNaN(pickupAt)) throw bad('Pickup date & time is required');
  if (pickupAt.getTime() < Date.now() + 30 * 60000) throw bad('Pickup time must be at least 30 minutes from now');
  if (pickupAt.getTime() > Date.now() + 90 * 864e5) throw bad('Bookings can be made up to 90 days in advance');
  const lug = body.luggage || {};
  const n = (x) => Math.min(10, Math.max(0, parseInt(x, 10) || 0));
  const luggage = { large: n(lug.large), medium: n(lug.medium), small: n(lug.small), weightKg: Math.min(200, Math.max(0, Number(lug.weightKg) || 0)), description: String(lug.description || '').slice(0, 300) };
  return { from: dir === 'to' ? city : term, to: dir === 'to' ? term : city, pickupAt, tripType: 'airport', days: 1, luggage, car: 'dzire', rentalPackage: null,
    airportTrip: { dir, terminal: t.key, flight } };
}

async function quote(trip, passengers) {
  let route;
  if (trip.tripType === 'rental') {
    // No fixed route for a rental. If a drop point is given, show it for the driver's planning.
    const sameSpot = geo.haversineKm(trip.from, trip.to) < 0.3;
    route = sameSpot ? { source: 'rental', distanceKm: 0, durationMin: 0, geometry: [[trip.from.lat, trip.from.lng]], steps: [] } : { ...(await geo.getRoute(trip.from, trip.to)), source: 'rental' };
  } else route = await geo.getRoute(trip.from, trip.to, trip.stops || []);
  // Fare rules (luggage, seats, terminal…) throw plain errors – return them to the customer as a clear 400 message
  let fare;
  try { fare = await fareEngine.calc({
    distanceKm: route.distanceKm, durationMin: route.durationMin, pickupAt: trip.pickupAt.toISOString(),
    tripType: trip.tripType, days: trip.days, airport: trip.from.airport || trip.to.airport, drop: { lat: trip.to.lat, lng: trip.to.lng },
    luggage: trip.luggage, passengers, car: trip.car, rentalPackage: trip.rentalPackage, airportTrip: trip.airportTrip, stops: (trip.stops || []).length,
  }); } catch (e) { throw bad(e.message); }
  return { route, fare };
}

// OTPs for bookings (key = booking ID) and accounts (key = "cust:<id>:verify" / "cust:<id>:reset").
// Only an HMAC of key+code is stored. 5 min validity, 5 attempts, 30 s cooldown, max 6 sends per key.
async function issueOtp(b, purpose = `verify booking ${b.id}`) {
  const last = db.prepare('SELECT created_at FROM otps WHERE booking_id = ? ORDER BY id DESC LIMIT 1').get(b.id);
  if (last && Date.now() - last.created_at < 30000) throw new HttpError(429, 'Please wait 30 seconds before requesting a new OTP');
  const count = db.prepare('SELECT COUNT(*) c FROM otps WHERE booking_id = ? AND created_at > ?').get(b.id, Date.now() - 864e5).c;
  if (count >= 6) throw new HttpError(429, 'OTP limit reached. Please try again tomorrow or call us.');
  const code = sec.otpCode();
  db.prepare('UPDATE otps SET used = 1 WHERE booking_id = ?').run(b.id);
  db.prepare('INSERT INTO otps(booking_id, code_hash, expires_at, created_at) VALUES (?,?,?,?)').run(b.id, sec.hmac(b.id + code), Date.now() + 5 * 60000, Date.now());
  const delivery = await sendOtp(b.phone, b.email, code, purpose);
  if (cfg.showOtp) console.log(`[OTP] ${b.id}: ${code}`);
  return { delivery, devOtp: cfg.showOtp ? code : undefined };
}
function checkOtp(key, codeIn) {
  const o = db.prepare('SELECT * FROM otps WHERE booking_id = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(key);
  if (!o) throw bad('No active OTP. Please request a new one.');
  if (Date.now() > o.expires_at) throw bad('OTP expired. Please request a new one.');
  if (o.attempts >= 5) throw bad('Too many wrong attempts. Please request a new OTP.');
  const code = String(codeIn || '').replace(/\D/g, '');
  if (!sec.safeEqual(sec.hmac(key + code), o.code_hash)) {
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(o.id);
    throw bad(`Incorrect OTP. ${4 - o.attempts} attempt(s) left.`);
  }
  db.prepare('UPDATE otps SET used = 1 WHERE id = ?').run(o.id);
}

function financialYear(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

const nextInvoiceNo = () => { const fy = financialYear(); return `SHT/${fy}/${String(nextCounter('invoice-' + fy)).padStart(5, '0')}`; };

// Company (B2B) booking: confirmed right after OTP, invoiced to the company and billed on the monthly statement
function confirmCompanyBooking(b, by) {
  const inv = tx(() => {
    const inv = b.invoice_no || nextInvoiceNo();
    db.prepare("UPDATE bookings SET status='confirmed', payment_status='company_billed', payment_method='Company account', invoice_no=?, invoice_at=COALESCE(invoice_at, ?) WHERE id=?").run(inv, nowIso(), b.id);
    logEvent(b.id, 'payment', 'Billed to company account – payable on the monthly statement', by);
    logEvent(b.id, 'invoice', `Invoice ${inv} issued to the company`, by);
    return inv;
  });
  notifyBookingConfirmed(getBooking(b.id));
  return inv;
}

function confirmPayment(b, method, ref, by) {
  const inv = tx(() => {
    const fy = financialYear();
    const inv = b.invoice_no || `SHT/${fy}/${String(nextCounter('invoice-' + fy)).padStart(5, '0')}`;
    db.prepare(`UPDATE bookings SET payment_status='paid', payment_method=COALESCE(?, payment_method), payment_ref=COALESCE(?, payment_ref),
      paid_at=COALESCE(paid_at, ?), status=CASE WHEN status IN ('payment_pending','payment_review') THEN 'confirmed' ELSE status END,
      invoice_no=?, invoice_at=COALESCE(invoice_at, ?) WHERE id=?`).run(method || null, ref || null, nowIso(), inv, nowIso(), b.id);
    logEvent(b.id, 'payment', `Payment received (${method || b.payment_method || 'UPI'}${ref ? ', ref ' + ref : ''}) – verified by ${by}`, by);
    logEvent(b.id, 'invoice', `Invoice ${inv} issued`, by);
    return inv;
  });
  notifyBookingConfirmed(getBooking(b.id));
  return inv;
}

// ---------- public API ----------
app.get('/api/config', (req, res) => {
  const rc = cfg.rateCard.dzire;
  res.json({
    business: cfg.business, idTypes: V.ID_TYPES, statusLabels: STATUS_LABELS, ncr: geo.NCR,
    car: {
      key: 'dzire', name: rc.name, seats: rc.seats, luggage: rc.luggage,
      features: ['AC', 'GPS tracked', 'Dashcam (front + cabin recording)', 'Company-fitted music system (Bluetooth / USB / FM)', 'CNG + Petrol', '4 seats + driver', 'Boot ~378 L', 'Mobile charger', 'First-aid kit', 'Verified driver'],
    },
    rateCard: rc,
    places: geo.PLACES.map(({ name, city, lat, lng, airport }) => ({ name, city, lat, lng, airport: !!airport })),
    otpDevMode: cfg.showOtp,
    ai: { chat: !!process.env.ANTHROPIC_API_KEY },
    engine: require('./corebridge').enabled() ? 'core' : 'js',
    razorpay: require('./razorpay').enabled(cfg) ? { enabled: true, keyId: cfg.razorpay.keyId } : { enabled: false },
    mail: { configured: !!cfg.smtp.host },
    waBooking: require('./wabooking').enabled(cfg),
  });
});

// Contact / enquiry form → alerts the owner (WhatsApp + email) and acknowledges the sender by email.
app.post('/api/contact', wrap(async (req, res) => {
  rateLimit('contact:' + req.ip, 5, 600000);
  const name = String(req.body.name || '').trim().slice(0, 80);
  const phone = String(req.body.phone || '').trim().slice(0, 20);
  const email = String(req.body.email || '').trim().slice(0, 120);
  const message = String(req.body.message || '').trim().slice(0, 2000);
  if (name.length < 2) throw bad('Please enter your name');
  if (!V.validPhone(V.normPhone(phone)) && !V.validEmail(email)) throw bad('Please enter a valid phone or email so we can reply');
  if (message.length < 5) throw bad('Please enter your message');
  await notifyOwner(`Website enquiry from ${name} – ${cfg.business.name}`,
    `New enquiry via the website:\n\nName: ${name}\nPhone: ${phone || '-'}\nEmail: ${email || '-'}\n\n${message}`);
  if (V.validEmail(email)) sendEmail(email, `We received your message – ${cfg.business.name}`,
    `Hi ${name},\n\nThanks for contacting ${cfg.business.name}. We have received your message and will reply shortly.\n\nYour message:\n${message}\n\n${cfg.business.name} · ${cfg.business.officePhone || cfg.business.phone}`).catch(() => {});
  res.json({ ok: true });
}));

app.get('/api/places', wrap(async (req, res) => res.json(await geo.searchPlaces(req.query.q))));

app.get('/api/reverse', wrap(async (req, res) => {
  const lat = +req.query.lat, lng = +req.query.lng;
  if (!isFinite(lat) || !isFinite(lng)) throw bad('Invalid coordinates');
  const near = geo.PLACES.map((p) => ({ p, d: geo.haversineKm(p, { lat, lng }) })).sort((a, b) => a.d - b.d)[0];
  let name = near && near.d < 0.4 ? near.p.name : `Pinned location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  try {
    const r = await fetch(`${cfg.nominatimUrl}/reverse?format=json&zoom=17&lat=${lat}&lon=${lng}`, { headers: { 'User-Agent': 'ShubhTravel/1.0 (cab booking app)' }, signal: AbortSignal.timeout(5000) });
    if (r.ok) { const j = await r.json(); if (j.display_name) name = j.display_name.split(',').slice(0, 4).join(','); }
  } catch { /* keep fallback */ }
  res.json({ name, lat, lng, airport: /airport|terminal/i.test(name) });
}));

app.post('/api/quote', wrap(async (req, res) => {
  rateLimit('quote:' + req.ip, 60, 60000);
  const trip = parseTrip(req.body);
  const { route, fare } = await quote(trip, Number(req.body.passengers) || 1);
  res.json({ from: trip.from, to: trip.to, stops: trip.stops || [], pickupAt: trip.pickupAt, route, fare });
}));

// UPI QR for one of our accounts.
//  • Normal UPI ID: our own QR with the amount and a note pre-filled (only pa, pn, am, cu, tn – the widely accepted set).
//  • Merchant QR (e.g. Paytm): UPI apps reject self-made QRs for merchant IDs ("QR not supported"), so we show the
//    merchant's original static QR unchanged and the customer types the amount (fixedAmount: false).
async function upiQr(key, amount, note) {
  const accounts = cfg.business.upiAccounts;
  const acc = accounts.find((a) => a.key === key) || accounts[0];
  let upiLink, fixedAmount = true;
  if (acc.staticQr) { upiLink = acc.staticQr; fixedAmount = false; }
  else {
    const u = new URLSearchParams({ pa: acc.upiId, pn: cfg.business.upiName, am: amount.toFixed(2), cu: 'INR', tn: String(note).slice(0, 50) });
    upiLink = 'upi://pay?' + u.toString().replace(/\+/g, '%20').replace(/%40/g, '@');
  }
  return { amount, fixedAmount, account: acc.key, accounts: accounts.map(({ key: k, label, upiId }) => ({ key: k, label, upiId })), upiId: acc.upiId, payee: cfg.business.upiName,
    upiLink, qr: await QRCode.toDataURL(upiLink, { margin: 1, width: 280, errorCorrectionLevel: 'M' }) };
}

// Quick UPI payment (any amount, e.g. ₹1 test, balance or tip) into one of our UPI accounts. Only builds a QR/link.
app.get('/api/upi-qr', wrap(async (req, res) => {
  rateLimit('upiqr:' + req.ip, 60, 60000);
  const amount = Math.round(Number(req.query.amount) * 100) / 100;
  if (!(amount >= 1 && amount <= 100000)) throw bad('Enter an amount between ₹1 and ₹1,00,000');
  const note = String(req.query.note || 'Shubh-Travel payment').replace(/[^\w .,/-]/g, '').slice(0, 50) || 'Shubh-Travel payment';
  res.json(await upiQr(req.query.to, amount, note));
}));

app.post('/api/validate-id', (req, res) => {
  const r = V.validateId(req.body.type, req.body.number);
  res.json({ ok: r.ok, error: r.error, masked: r.ok ? V.maskId(req.body.type, r.normalized) : undefined });
});

app.post('/api/bookings', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const cust = admin ? null : customerOf(req);
  if (!admin && !cust) throw new HttpError(401, 'Please log in or create an account to book');
  if (!admin) rateLimit('book:' + cust.id, 10, 3600000);
  const body = req.body || {};
  const trip = parseTrip(body);
  const c = { ...(body.customer || {}) };
  // A logged-in customer always books with their own verified mobile and email
  if (cust) { const p = publicCustomer(cust); c.phone = p.phone; c.email = p.email; c.name = c.name || p.name; }
  // B2B: bill to the employee's company (employee self-booking), or office phone booking for a company
  let company = null;
  if (body.billing === 'company') {
    if (cust) {
      const m = membershipOf(cust);
      if (!m) throw new HttpError(403, 'Your mobile number is not on a company account. Choose personal payment or ask your travel desk to add you.');
      company = db.prepare('SELECT * FROM companies WHERE id = ?').get(m.company_id);
    } else {
      company = db.prepare('SELECT * FROM companies WHERE id = ? AND active = 1').get(Number(body.companyId));
      if (!company) throw bad('Select an active company to bill');
    }
  }
  const name = String(c.name || '').trim();
  if (name.length < 2 || name.length > 80) throw bad('Enter the full name of the person booking');
  if (!V.validPhone(c.phone)) throw bad('Enter a valid 10-digit Indian mobile number');
  if (!V.validEmail(c.email)) throw bad('Enter a valid email address');
  if (cust && body.useSavedId && cust.id_enc) { c.idType = cust.id_type; try { c.idNumber = sec.decrypt(cust.id_enc); } catch { throw bad('Your saved ID could not be read – please enter it again'); } }
  const idType = String(c.idType || '');
  if (!V.ID_TYPES[idType]) throw bad('Select an ID card type (Aadhaar, PAN, Driving Licence, Voter ID or Passport)');
  const idNorm = V.normalizeId(idType, c.idNumber);
  if (!idNorm || idNorm.length < 6 || idNorm.length > 20) throw bad('ID card number is required');
  const idCheck = V.validateId(idType, idNorm);
  // Format validation is optional per business rule: invalid format is recorded, blocked only if strictId=true
  if (body.strictId && !idCheck.ok) throw bad(idCheck.error);

  const pax = Array.isArray(body.passengers) ? body.passengers : [];
  // Passenger rules (commercial cab): max seats counts every adult, child and baby; adult = 12+, child = 0–11 (age required);
  // the lead passenger is an adult (18+) with a name; other names are optional.
  const passengers = pax.slice(0, 10).map((p) => {
    const raw = p.age === '' || p.age == null ? null : parseInt(p.age, 10);
    const age = Number.isFinite(raw) ? Math.min(120, Math.max(0, raw)) : null;
    const type = p.type === 'child' || (p.type == null && age != null && age <= 11) ? 'child' : 'adult';
    const title = (type === 'child' ? ['Mstr', 'Miss'] : ['Mr', 'Mrs', 'Ms', 'Dr']).includes(p.title) ? p.title : '';
    const implied = { Mr: 'M', Mstr: 'M', Mrs: 'F', Ms: 'F', Miss: 'F' }[title] || '';
    return { title, name: String(p.name || '').trim().slice(0, 80), age, gender: ['M', 'F', 'O'].includes(p.gender) ? p.gender : implied, phone: V.normPhone(p.phone || '').slice(0, 10), type };
  });
  if (!passengers.length) throw bad('Add at least one passenger');
  if (passengers.length > cfg.rateCard.dzire.seats) throw bad(`A Dzire seats at most ${cfg.rateCard.dzire.seats} passengers in total – every child and baby counts as a passenger`);
  const lead = passengers[0];
  if (lead.type !== 'adult' || lead.name.length < 2) throw bad('Enter the full name of the lead passenger (an adult)');
  if (!(lead.age >= 18 && lead.age <= 120)) throw bad('The lead passenger must be an adult aged 18 or above');
  if (body.source !== 'phone' && (!lead.title || !lead.gender)) throw bad('Choose the lead passenger’s title (Mr / Mrs / Ms / Dr) and gender');
  if (passengers.some((p) => p.type === 'child' && (p.age == null || p.age > 11))) throw bad('Enter each child’s age (0–11 years)');
  if (passengers.some((p, i) => i > 0 && p.type === 'adult' && p.age != null && (p.age < 12 || p.age > 120))) throw bad('Adult passengers must be 12 years or older – add younger ones as children');

  let idDoc = null;
  if (body.idDoc) {
    const m = String(body.idDoc).match(/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw bad('ID document must be a PNG, JPG, WEBP or PDF');
    const buf = Buffer.from(m[3], 'base64');
    if (buf.length > 2.5 * 1024 * 1024) throw bad('ID document must be under 2.5 MB');
    const magic = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff], webp: [0x52, 0x49, 0x46, 0x46], pdf: [0x25, 0x50, 0x44, 0x46] }[m[2] || 'pdf'];
    if (!magic.every((x, i) => buf[i] === x)) throw bad('ID document file is damaged or not the type it claims to be');
    idDoc = { ext: m[2] || 'pdf', buf };
  }

  const { route, fare } = await quote(trip, passengers.length);
  if (company && company.credit_limit > 0 && companyUnpaid(company.id) + fare.total > company.credit_limit) {
    throw bad(`${company.name}'s credit limit is reached. Please pay personally, or ask your travel desk to clear the pending statement.`);
  }
  const date = new Date();
  const id = `ST${String(date.getFullYear()).slice(2)}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}${sec.token(3).toUpperCase()}`;
  const accessToken = sec.token();
  let docFile = null;
  // ID documents are stored AES-256-GCM encrypted (.enc); only an owner/staff request decrypts them.
  if (idDoc) { docFile = `${id}.${idDoc.ext}.enc`; fs.writeFileSync(path.join(dataDir, 'uploads', docFile), sec.encryptBuf(idDoc.buf)); }

  db.prepare(`INSERT INTO bookings (id, access_token, status, source, pickup_name, pickup_lat, pickup_lng, drop_name, drop_lat, drop_lng, airport,
    pickup_at, trip_type, days, car_type, distance_km, duration_min, route_source, route_json, fare_json, total,
    customer_name, phone, email, id_type, id_number_enc, id_masked, id_format_valid, id_doc, passengers_json, luggage_json, notes,
    customer_id, phone_hash, email_hash, rental_package, company_id, billing)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, accessToken, 'otp_pending', admin && body.source === 'phone' ? 'phone' : 'web',
    trip.from.name, trip.from.lat, trip.from.lng, trip.to.name, trip.to.lat, trip.to.lng, trip.from.airport || trip.to.airport ? 1 : 0,
    trip.pickupAt.toISOString(), trip.tripType, trip.days, trip.car, fare.distanceKm, fare.durationMin, route.source,
    JSON.stringify({ geometry: route.geometry, steps: route.steps, stops: trip.stops || [] }), JSON.stringify(fare), fare.total,
    encPII(name), encPII(V.normPhone(c.phone)), encPII(String(c.email).trim().toLowerCase()), idType, sec.encrypt(idNorm), V.maskId(idType, idNorm),
    idCheck.ok ? 1 : 0, docFile, encPII(JSON.stringify(passengers)), JSON.stringify(trip.luggage), encPII(String(body.notes || '').slice(0, 500)),
    cust ? cust.id : null, phoneHash(c.phone), emailHash(c.email), trip.rentalPackage, company ? company.id : null, company ? 'company' : 'personal');
  logEvent(id, 'created', `Booking created (${admin && body.source === 'phone' ? 'phone booking by admin' : 'website'}${trip.tripType === 'rental' ? `, rental ${fare.packageLabel}` : ''}${trip.tripType === 'airport' ? `, airport ${fare.airport.dir} ${fare.airport.terminal}${fare.airport.flight ? ', flight ' + fare.airport.flight : ''}` : ''}${company ? `, billed to ${company.name}` : ''})`, who(req));
  if (!idCheck.ok) logEvent(id, 'id_warning', `ID format check: ${idCheck.error}`, who(req));
  if (cust && body.saveId !== false && !body.useSavedId) {
    db.prepare('UPDATE customers SET id_type = ?, id_enc = ?, id_masked = ? WHERE id = ?').run(idType, sec.encrypt(idNorm), V.maskId(idType, idNorm), cust.id);
  }
  // A logged-in customer's mobile & email were OTP-verified when the account was created, and the booking always uses
  // that same mobile & email – so no second OTP. Office phone bookings still verify the customer's mobile by OTP.
  if (cust) {
    db.prepare("UPDATE bookings SET status='payment_pending', otp_verified_at=? WHERE id=?").run(nowIso(), id);
    logEvent(id, 'otp', 'Mobile & email already verified (customer account)', who(req));
    if (company) {
      confirmCompanyBooking(getBooking(id), who(req));
      return res.status(201).json({ id, total: fare.total, idCheck: { ok: idCheck.ok, error: idCheck.error }, verified: true, status: 'confirmed', billing: 'company' });
    }
    return res.status(201).json({ id, total: fare.total, idCheck: { ok: idCheck.ok, error: idCheck.error }, verified: true, status: 'payment_pending' });
  }
  const b = getBooking(id);
  const otp = await issueOtp(b);
  res.status(201).json({ id, total: fare.total, idCheck: { ok: idCheck.ok, error: idCheck.error }, otp });
}));

// ---------- customer account API ----------
const findByLogin = (login) => {
  const s = String(login || '').trim();
  return s.includes('@') ? db.prepare('SELECT * FROM customers WHERE email_hash = ?').get(emailHash(s))
    : V.validPhone(s) ? db.prepare('SELECT * FROM customers WHERE phone_hash = ?').get(phoneHash(s)) : null;
};
const otpTarget = (c, kind) => ({ id: `cust:${c.id}:${kind}`, phone: decPII(c.phone_enc), email: decPII(c.email_enc) });
const checkPassword = (pw) => {
  const p = String(pw || '');
  if (p.length < 8 || p.length > 128) throw bad('Password must be 8–128 characters');
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw bad('Password must contain letters and at least one number');
};

// ---------- V2 marketplace: vendor (car-owner) accounts ----------
const VEND_TTL = 30 * 864e5;
const loadVendor = (id) => db.prepare('SELECT * FROM vendors WHERE id = ?').get(Number(id));
const signVend = (exp, v) => sec.hmac(`vend:${exp}:${v.id}:${v.password_hash}`);
const vendToken = (v) => { const exp = Date.now() + VEND_TTL; return `${exp}.${v.id}.${signVend(exp, v)}`; };
function vendorOf(req) {
  if (req.vendor !== undefined) return req.vendor;
  req.vendor = null;
  const [exp, id, sig] = String(req.get('x-vendor-token') || '').split('.');
  if (!exp || !id || !sig || !(Number(exp) > Date.now())) return null;
  const v = loadVendor(id);
  if (v && v.status === 'active' && sec.safeEqual(sig, signVend(exp, v))) req.vendor = v;
  return req.vendor;
}
const requireVendor = (req, res, next) => (vendorOf(req) ? next() : next(new HttpError(401, 'Please log in to your vendor account')));
const publicVendor = (v) => ({ id: v.id, name: decPII(v.name_enc), phone: decPII(v.phone_enc), email: decPII(v.email_enc), companyName: v.company_name || null, gstin: v.gstin || null, wallet: v.wallet_balance, status: v.status });
const vendorByLogin = (login) => { const s = String(login || '').trim(); return s.includes('@') ? db.prepare('SELECT * FROM vendors WHERE email_hash = ?').get(emailHash(s)) : V.validPhone(s) ? db.prepare('SELECT * FROM vendors WHERE phone_hash = ?').get(phoneHash(s)) : null; };

app.post('/api/vendor/register', wrap(async (req, res) => {
  rateLimit('vreg:' + req.ip, 8, 3600000);
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 80) throw bad('Enter your name');
  if (!V.validPhone(b.phone)) throw bad('Enter a valid 10-digit mobile number');
  if (!V.validEmail(b.email)) throw bad('Enter a valid email address');
  checkPassword(b.password);
  const ph = phoneHash(b.phone), eh = emailHash(b.email);
  if (db.prepare('SELECT 1 FROM vendors WHERE phone_hash = ? OR email_hash = ?').get(ph, eh)) throw new HttpError(409, 'A vendor account with this mobile or email already exists. Please log in.');
  const r = db.prepare('INSERT INTO vendors (name_enc, phone_enc, email_enc, phone_hash, email_hash, password_hash, company_name, gstin) VALUES (?,?,?,?,?,?,?,?)')
    .run(encPII(name), encPII(V.normPhone(b.phone)), encPII(String(b.email).trim().toLowerCase()), ph, eh, sec.hashPassword(b.password), String(b.companyName || '').slice(0, 120) || null, b.gstin ? String(b.gstin).toUpperCase().slice(0, 15) : null);
  const v = loadVendor(r.lastInsertRowid);
  res.status(201).json({ token: vendToken(v), vendor: publicVendor(v) });
}));

app.post('/api/vendor/login', wrap(async (req, res) => {
  rateLimit('vlogin:' + req.ip, 15, 600000);
  const v = vendorByLogin(req.body.login);
  if (!v || !sec.verifyPassword(req.body.password || '', v.password_hash)) throw new HttpError(401, 'Wrong mobile/email or password');
  if (v.status !== 'active') throw new HttpError(403, 'This vendor account is suspended. Please contact Shubh-Travel.');
  db.prepare('UPDATE vendors SET last_login_at = ? WHERE id = ?').run(nowIso(), v.id);
  res.json({ token: vendToken(v), vendor: publicVendor(v) });
}));

app.get('/api/vendor/me', requireVendor, (req, res) => res.json(publicVendor(req.vendor)));

app.post('/api/vendor/password', requireVendor, (req, res) => {
  if (!sec.verifyPassword(req.body.current || '', req.vendor.password_hash)) throw bad('Current password is wrong');
  checkPassword(req.body.password);
  db.prepare('UPDATE vendors SET password_hash = ? WHERE id = ?').run(sec.hashPassword(req.body.password), req.vendor.id);
  res.json({ token: vendToken(loadVendor(req.vendor.id)) });
});

// Vendor inventory — each car is one `vehicles` row tagged with vendor_id + its per-km price.
const vendorVehicle = (v) => ({ id: v.id, number: v.number, model: v.model, carType: v.car_type, color: v.color, fuel: v.fuel, year: v.year, seats: v.seats, pricePerKm: v.price_per_km, gpsDeviceId: v.gps_device_id, driverName: v.driver_name, driverPhone: v.driver_phone, active: !!v.active });
app.get('/api/vendor/vehicles', requireVendor, (req, res) => {
  res.json(db.prepare('SELECT * FROM vehicles WHERE vendor_id = ? ORDER BY active DESC, number').all(req.vendor.id).map(vendorVehicle));
});
app.post('/api/vendor/vehicles', requireVendor, (req, res) => {
  const b = req.body || {};
  const number = V.normVehicle(b.number);
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(number) && !/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(number)) throw bad('Enter a valid vehicle registration number, e.g. DL1CAB1234');
  if (b.driverPhone && !V.validPhone(b.driverPhone)) throw bad('Invalid driver mobile number');
  const ppk = b.pricePerKm === '' || b.pricePerKm == null ? null : Number(b.pricePerKm);
  if (ppk != null && (!isFinite(ppk) || ppk < 0 || ppk > 1000)) throw bad('Enter a valid price per km (₹0–1000)');
  const carType = String(b.carType || 'sedan').toLowerCase().slice(0, 20);
  const seats = Math.min(10, Math.max(1, parseInt(b.seats, 10) || 4));
  const ex = db.prepare('SELECT id, vendor_id FROM vehicles WHERE number = ?').get(number);
  if (ex && ex.vendor_id !== req.vendor.id) throw bad('This vehicle number is already registered on the platform');
  const vals = [b.model ? String(b.model).slice(0, 60) : 'Sedan', carType, b.color || null, b.fuel || null, parseInt(b.year, 10) || null, seats, b.driverName ? String(b.driverName).slice(0, 60) : null, b.driverPhone ? V.normPhone(b.driverPhone) : null, ppk, b.active === false ? 0 : 1, req.vendor.id];
  if (ex) db.prepare('UPDATE vehicles SET model=?, car_type=?, color=?, fuel=?, year=?, seats=?, driver_name=?, driver_phone=?, price_per_km=?, active=?, vendor_id=? WHERE id=?').run(...vals, ex.id);
  else db.prepare('INSERT INTO vehicles (model, car_type, color, fuel, year, seats, driver_name, driver_phone, price_per_km, active, vendor_id, number) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...vals, number);
  res.json({ ok: true, number });
});

// Owner view of vendors (and suspend / reactivate)
app.get('/api/admin/vendors', requireOwner, (req, res) => {
  res.json(db.prepare('SELECT * FROM vendors ORDER BY created_at DESC').all().map((v) => ({ ...publicVendor(v), cars: db.prepare('SELECT COUNT(*) c FROM vehicles WHERE vendor_id = ?').get(v.id).c, createdAt: v.created_at, lastLoginAt: v.last_login_at })));
});
app.post('/api/admin/vendors/:id/status', requireOwner, (req, res) => {
  const v = loadVendor(req.params.id); if (!v) throw bad('Vendor not found');
  const status = req.body.status === 'suspended' ? 'suspended' : 'active';
  db.prepare('UPDATE vendors SET status = ? WHERE id = ?').run(status, v.id);
  audit(req, 'vendor_status', `${status} vendor #${v.id}`);
  res.json({ ok: true, status });
});

// ---------- V2 driver duty app ----------
const DRV_TTL = 30 * 864e5;
const loadDriver = (id) => db.prepare('SELECT * FROM driver_accounts WHERE id = ?').get(Number(id));
const signDrv = (exp, d) => sec.hmac(`drv:${exp}:${d.id}:${d.password_hash}`);
const drvToken = (d) => { const exp = Date.now() + DRV_TTL; return `${exp}.${d.id}.${signDrv(exp, d)}`; };
function driverOf(req) {
  if (req.driver !== undefined) return req.driver;
  req.driver = null;
  const [exp, id, sig] = String(req.get('x-driver-token') || '').split('.');
  if (!exp || !id || !sig || !(Number(exp) > Date.now())) return null;
  const d = loadDriver(id);
  if (d && d.status === 'active' && sec.safeEqual(sig, signDrv(exp, d))) req.driver = d;
  return req.driver;
}
const requireDriver = (req, res, next) => (driverOf(req) ? next() : next(new HttpError(401, 'Please log in to your driver account')));
const driverRating = (d) => (d.rating_count ? Math.round((d.rating_sum / d.rating_count) * 10) / 10 : null);
const publicDriver = (d) => ({ id: d.id, name: decPII(d.name_enc), phone: decPII(d.phone_enc), status: d.status, rating: driverRating(d), ratingCount: d.rating_count });
// A driver is linked to the cars whose registered driver mobile matches their login mobile.
const driverVehicleIds = (d) => db.prepare('SELECT id FROM vehicles WHERE driver_phone = ?').all(V.normPhone(decPII(d.phone_enc))).map((r) => r.id);
function driverBooking(req) {
  const b = getBooking(req.params.id);
  const ids = driverVehicleIds(req.driver);
  if (!b.vehicle_id || !ids.includes(b.vehicle_id)) throw new HttpError(403, 'This trip is not assigned to you');
  return b;
}
const drvActor = (req) => `driver ${decPII(req.driver.name_enc) || req.driver.id}`;

app.post('/api/driver/register', wrap(async (req, res) => {
  rateLimit('dreg:' + req.ip, 8, 3600000);
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 80) throw bad('Enter your name');
  if (!V.validPhone(b.phone)) throw bad('Enter a valid 10-digit mobile number (the same one registered on your car)');
  checkPassword(b.password);
  const ph = phoneHash(b.phone);
  if (db.prepare('SELECT 1 FROM driver_accounts WHERE phone_hash = ?').get(ph)) throw new HttpError(409, 'A driver account with this mobile already exists. Please log in.');
  const r = db.prepare('INSERT INTO driver_accounts (name_enc, phone_enc, phone_hash, password_hash) VALUES (?,?,?,?)')
    .run(encPII(name), encPII(V.normPhone(b.phone)), ph, sec.hashPassword(b.password));
  res.status(201).json({ token: drvToken(loadDriver(r.lastInsertRowid)), driver: publicDriver(loadDriver(r.lastInsertRowid)) });
}));

app.post('/api/driver/login', wrap(async (req, res) => {
  rateLimit('dlogin:' + req.ip, 15, 600000);
  const d = V.validPhone(req.body.login) ? db.prepare('SELECT * FROM driver_accounts WHERE phone_hash = ?').get(phoneHash(req.body.login)) : null;
  if (!d || !sec.verifyPassword(req.body.password || '', d.password_hash)) throw new HttpError(401, 'Wrong mobile or password');
  if (d.status !== 'active') throw new HttpError(403, 'This driver account is suspended. Please contact Shubh-Travel.');
  db.prepare('UPDATE driver_accounts SET last_login_at = ? WHERE id = ?').run(nowIso(), d.id);
  res.json({ token: drvToken(d), driver: publicDriver(d) });
}));

app.get('/api/driver/me', requireDriver, (req, res) => res.json(publicDriver(req.driver)));

// A driver's trip, trimmed for the duty screen (customer name + phone shown so the driver can call; ID etc. hidden).
function dutyView(b) {
  const s = serialize(b, { admin: false });
  const next = b.status === 'assigned' ? (b.driver_arrived_at ? 'start' : (b.driver_enroute_at ? 'arrived' : 'enroute')) : b.status === 'on_trip' ? 'complete' : 'done';
  return {
    id: b.id, status: b.status, statusLabel: STATUS_LABELS[b.status] || b.status, next,
    pickup: s.pickup, drop: s.drop, pickupAt: b.pickup_at, tripType: b.trip_type, total: b.total,
    customer: { name: b.customer_name, phone: b.phone }, // driver needs the real number to call
    enrouteAt: b.driver_enroute_at, arrivedAt: b.driver_arrived_at, startedAt: b.trip_started_at, endedAt: b.trip_ended_at,
    rated: b.driver_rating != null,
  };
}
app.get('/api/driver/trips', requireDriver, (req, res) => {
  const ids = driverVehicleIds(req.driver);
  if (!ids.length) return res.json([]);
  const rows = db.prepare(`SELECT * FROM bookings WHERE vehicle_id IN (${ids.map(() => '?').join(',')}) AND status IN ('assigned','on_trip') ORDER BY pickup_at`).all(...ids).map(hydrate);
  res.json(rows.map(dutyView));
});
app.get('/api/driver/trips/:id', requireDriver, (req, res) => res.json(dutyView(driverBooking(req))));

app.post('/api/driver/trips/:id/enroute', requireDriver, (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'assigned') throw bad('You can start duty only for an assigned trip');
  db.prepare('UPDATE bookings SET driver_enroute_at = COALESCE(driver_enroute_at, ?) WHERE id = ?').run(nowIso(), b.id);
  logEvent(b.id, 'driver_enroute', 'Driver started duty – on the way to pickup (GPS tracking on)', drvActor(req));
  res.json(dutyView(getBooking(b.id)));
});
app.post('/api/driver/trips/:id/arrived', requireDriver, (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'assigned') throw bad('Trip is not in the pickup stage');
  db.prepare('UPDATE bookings SET driver_arrived_at = COALESCE(driver_arrived_at, ?), driver_enroute_at = COALESCE(driver_enroute_at, ?) WHERE id = ?').run(nowIso(), nowIso(), b.id);
  logEvent(b.id, 'driver_arrived', 'Driver reached the pickup point', drvActor(req));
  res.json(dutyView(getBooking(b.id)));
});
// Ride start/finish are confirmed by an OTP the customer receives (shared with the driver) — proves the right trip.
app.post('/api/driver/trips/:id/start-otp', requireDriver, wrap(async (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'assigned') throw bad('Trip already started');
  const otp = await issueOtp({ id: `ride:${b.id}:start`, phone: b.phone, email: b.email }, 'start your ride');
  res.json({ ok: true, otp: otp && { devOtp: otp.devOtp } });
}));
app.post('/api/driver/trips/:id/start', requireDriver, (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'assigned') throw bad('Trip already started');
  checkOtp(`ride:${b.id}:start`, req.body.otp);
  db.prepare("UPDATE bookings SET status='on_trip', trip_started_at=?, driver_arrived_at=COALESCE(driver_arrived_at,?) WHERE id=?").run(nowIso(), nowIso(), b.id);
  logEvent(b.id, 'trip_start', 'Passenger picked up – ride started (confirmed by customer OTP)', drvActor(req));
  res.json(dutyView(getBooking(b.id)));
});
app.post('/api/driver/trips/:id/end-otp', requireDriver, wrap(async (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'on_trip') throw bad('Ride is not in progress');
  const otp = await issueOtp({ id: `ride:${b.id}:end`, phone: b.phone, email: b.email }, 'end your ride');
  res.json({ ok: true, otp: otp && { devOtp: otp.devOtp } });
}));
app.post('/api/driver/trips/:id/complete', requireDriver, wrap(async (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'on_trip') throw bad('Ride is not in progress');
  checkOtp(`ride:${b.id}:end`, req.body.otp);
  const endedAt = nowIso();
  const start = b.trip_started_at ? Date.parse(b.trip_started_at) : null;
  const gpsKm = b.vehicle_id && start ? trackData(b.vehicle_id, start).trailKm : null;
  const hrs = start ? Math.round(((Date.parse(endedAt) - start) / 3600000) * 100) / 100 : null;
  if (b.trip_type === 'rental') {
    const ex = await fareEngine.extras({ rentalPackage: b.rental_package, actualKm: gpsKm || 0, actualHours: hrs || 0 });
    const company = b.billing === 'company';
    const st = ex.total ? (company ? 'billed' : 'due') : 'none';
    const inv = company && ex.total ? nextInvoiceNo() : null;
    db.prepare("UPDATE bookings SET status='completed', trip_ended_at=?, actual_km=?, actual_hours=?, extra_json=?, extra_total=?, extra_status=?, extra_invoice_no=?, extra_invoice_at=? WHERE id=?")
      .run(endedAt, ex.actualKm, ex.actualHours, JSON.stringify(ex), ex.total, st, inv, inv ? endedAt : null, b.id);
  } else {
    db.prepare("UPDATE bookings SET status='completed', trip_ended_at=?, actual_km=?, actual_hours=? WHERE id=?").run(endedAt, gpsKm || null, hrs, b.id);
  }
  logEvent(b.id, 'trip_end', `Ride completed (confirmed by customer OTP)${gpsKm ? ` – ${gpsKm} km by GPS` : ''}`, drvActor(req));
  sendRideReceipt(b.id, req).catch((e) => console.error('Ride receipt email failed', e.message));
  res.json(dutyView(getBooking(b.id)));
}));

// Ratings: driver rates the customer; customer rates the driver (updates the driver's average).
const clampRating = (r) => { const n = parseInt(r, 10); if (!(n >= 1 && n <= 5)) throw bad('Rating must be 1 to 5'); return n; };
app.post('/api/driver/trips/:id/rate', requireDriver, (req, res) => {
  const b = driverBooking(req);
  if (b.status !== 'completed') throw bad('You can rate only after the ride is completed');
  if (b.driver_rating != null) throw bad('You have already rated this trip');
  db.prepare('UPDATE bookings SET driver_rating=?, driver_review=? WHERE id=?').run(clampRating(req.body.rating), String(req.body.review || '').slice(0, 500) || null, b.id);
  logEvent(b.id, 'rating', `Driver rated the trip ${req.body.rating}★`, drvActor(req));
  res.json({ ok: true });
});
app.post('/api/bookings/:id/rate', (req, res) => {
  const b = authBooking(req);
  if (b.status !== 'completed') throw bad('You can rate only after the ride is completed');
  if (b.cust_rating != null) throw bad('You have already rated this ride');
  const rating = clampRating(req.body.rating);
  db.prepare('UPDATE bookings SET cust_rating=?, cust_review=? WHERE id=?').run(rating, String(req.body.review || '').slice(0, 500) || null, b.id);
  // Roll the rating into the driver's account (matched by the car's registered mobile), if they have one.
  if (b.vehicle_id) {
    const v = db.prepare('SELECT driver_phone FROM vehicles WHERE id = ?').get(b.vehicle_id);
    const drv = v && v.driver_phone ? db.prepare('SELECT id FROM driver_accounts WHERE phone_hash = ?').get(phoneHash(v.driver_phone)) : null;
    if (drv) db.prepare('UPDATE driver_accounts SET rating_sum = rating_sum + ?, rating_count = rating_count + 1 WHERE id = ?').run(rating, drv.id);
  }
  logEvent(b.id, 'rating', `Customer rated the ride ${rating}★`, 'customer');
  res.json({ ok: true });
});

app.post('/api/auth/register', wrap(async (req, res) => {
  rateLimit('register:' + req.ip, 8, 3600000);
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 80) throw bad('Enter your full name');
  if (!V.validPhone(b.phone)) throw bad('Enter a valid 10-digit Indian mobile number');
  if (!V.validEmail(b.email)) throw bad('Enter a valid email address');
  checkPassword(b.password);
  const ph = phoneHash(b.phone), eh = emailHash(b.email);
  const existing = db.prepare('SELECT * FROM customers WHERE phone_hash = ? OR email_hash = ?').all(ph, eh);
  if (existing.some((x) => x.verified)) throw new HttpError(409, 'An account with this mobile or email already exists. Please log in or reset your password.');
  existing.forEach((x) => db.prepare('DELETE FROM customers WHERE id = ? AND verified = 0').run(x.id)); // abandoned sign-ups
  const r = db.prepare('INSERT INTO customers (name_enc, phone_enc, email_enc, phone_hash, email_hash, password_hash) VALUES (?,?,?,?,?,?)')
    .run(encPII(name), encPII(V.normPhone(b.phone)), encPII(String(b.email).trim().toLowerCase()), ph, eh, sec.hashPassword(b.password));
  const c = loadCustomer(r.lastInsertRowid);
  const otp = await issueOtp(otpTarget(c, 'verify'), 'verify your new account');
  res.status(201).json({ customerId: c.id, otp });
}));

app.post('/api/auth/verify', (req, res) => {
  rateLimit('cverify:' + req.ip, 30, 600000);
  const c = loadCustomer(req.body.customerId);
  if (!c) throw bad('Sign-up not found. Please register again.');
  if (!c.verified) { checkOtp(`cust:${c.id}:verify`, req.body.code); db.prepare('UPDATE customers SET verified = 1, last_login_at = ? WHERE id = ?').run(nowIso(), c.id); }
  else throw bad('Account already verified. Please log in.');
  const v = loadCustomer(c.id);
  res.json({ token: custToken(v), user: publicCustomer(v) });
});

app.post('/api/auth/resend', wrap(async (req, res) => {
  const c = loadCustomer(req.body.customerId);
  if (!c || c.verified) throw bad('Nothing to verify');
  res.json(await issueOtp(otpTarget(c, 'verify'), 'verify your new account'));
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  rateLimit('clogin:' + req.ip, 15, 600000);
  rateLimit('cloginid:' + String(req.body.login || '').toLowerCase(), 8, 600000);
  const c = findByLogin(req.body.login);
  if (!c || !sec.verifyPassword(req.body.password || '', c.password_hash)) throw new HttpError(401, 'Wrong mobile/email or password');
  if (!c.verified) {
    const otp = await issueOtp(otpTarget(c, 'verify'), 'verify your new account').catch(() => null);
    const e = new HttpError(403, 'Please verify your mobile/email with the OTP we just sent'); e.extra = { needVerify: true, customerId: c.id, otp }; throw e;
  }
  db.prepare('UPDATE customers SET last_login_at = ? WHERE id = ?').run(nowIso(), c.id);
  res.json({ token: custToken(c), user: publicCustomer(c) });
}));

// Forgot password: same reply whether or not the account exists (no account discovery)
app.post('/api/auth/forgot', wrap(async (req, res) => {
  rateLimit('forgot:' + req.ip, 6, 3600000);
  const c = findByLogin(req.body.login);
  let otp;
  if (c && c.verified) otp = await issueOtp(otpTarget(c, 'reset'), 'reset your password').catch((e) => { if (e.status === 429) throw e; return null; });
  res.json({ ok: true, message: 'If an account exists, an OTP has been sent to its mobile and email.', otp: otp && { devOtp: otp.devOtp } });
}));

app.post('/api/auth/reset', (req, res) => {
  rateLimit('reset:' + req.ip, 15, 600000);
  const c = findByLogin(req.body.login);
  if (!c || !c.verified) throw bad('Incorrect OTP or account');
  checkOtp(`cust:${c.id}:reset`, req.body.code);
  checkPassword(req.body.password);
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(sec.hashPassword(req.body.password), c.id);
  const v = loadCustomer(c.id); // new hash → all older sessions stop working
  res.json({ token: custToken(v), user: publicCustomer(v) });
});

app.get('/api/auth/me', requireCustomer, (req, res) => res.json(publicCustomer(req.customer)));

app.post('/api/auth/password', requireCustomer, (req, res) => {
  if (!sec.verifyPassword(req.body.current || '', req.customer.password_hash)) throw bad('Current password is wrong');
  checkPassword(req.body.next);
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(sec.hashPassword(req.body.next), req.customer.id);
  const v = loadCustomer(req.customer.id);
  res.json({ token: custToken(v) });
});

app.get('/api/me/bookings', requireCustomer, (req, res) => {
  const rows = db.prepare('SELECT * FROM bookings WHERE customer_id = ? OR phone_hash = ? ORDER BY pickup_at DESC LIMIT 100').all(req.customer.id, req.customer.phone_hash);
  res.json(rows.map((r) => { const b = hydrate(r); return { id: b.id, status: b.status, statusLabel: STATUS_LABELS[b.status], pickupAt: b.pickup_at, pickup: b.pickup_name, drop: b.drop_name, total: b.total, invoiceNo: b.invoice_no,
    tripType: b.trip_type, paymentStatus: b.payment_status, billing: b.billing || 'personal', distanceKm: b.distance_km }; }));
});

app.get('/api/bookings/:id', (req, res) => res.json(serialize(authBooking(req), { admin: isAdmin(req) })));

app.post('/api/bookings/:id/otp/resend', wrap(async (req, res) => {
  const b = authBooking(req);
  if (b.status !== 'otp_pending') throw bad('Booking is already verified');
  res.json(await issueOtp(b));
}));

app.post('/api/bookings/:id/otp/verify', (req, res) => {
  const b = authBooking(req);
  if (b.status !== 'otp_pending') return res.json({ ok: true, status: b.status });
  checkOtp(b.id, req.body.code);
  db.prepare("UPDATE bookings SET status='payment_pending', otp_verified_at=? WHERE id=?").run(nowIso(), b.id);
  logEvent(b.id, 'otp', 'Mobile & email verified by OTP', who(req));
  if (b.billing === 'company') { confirmCompanyBooking(getBooking(b.id), who(req)); return res.json({ ok: true, status: 'confirmed', billing: 'company' }); }
  res.json({ ok: true, status: 'payment_pending' });
});

app.get('/api/bookings/:id/payment', wrap(async (req, res) => {
  const b = authBooking(req);
  if (b.status === 'otp_pending') throw bad('Verify OTP first');
  const extra = req.query.extra === '1';
  if (b.billing === 'company') throw bad('This trip is billed to your company account – nothing to pay now');
  if (extra && b.extra_status !== 'due') throw bad('No extra charges are due for this booking');
  const amount = extra ? b.extra_total : b.total;
  // The customer can choose which of our UPI accounts to pay into (?to=<key>); the first one is the default
  const q = await upiQr(req.query.to, amount, `Shubh-Travel ${extra ? 'extra' : 'booking'} ${b.id}`);
  res.json({ ...q, status: extra ? b.extra_status : b.payment_status });
}));

app.post('/api/bookings/:id/payment', (req, res) => {
  const b = authBooking(req);
  if (!['payment_pending', 'payment_review'].includes(b.status)) throw bad('Payment is not pending for this booking');
  const ref = String(req.body.ref || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{10,22}$/.test(ref)) throw bad('Enter the 12-digit UPI transaction ID / UTR shown in your UPI app');
  const dup = db.prepare('SELECT id FROM bookings WHERE payment_ref = ? AND id <> ?').get(ref, b.id);
  if (dup) throw bad('This transaction ID is already used for another booking');
  // Remember which of our UPI accounts the customer paid into, so the office checks the right bank/app
  const acc = cfg.business.upiAccounts.find((a) => a.key === req.body.to);
  const method = acc ? `UPI to ${acc.upiId}` : String(req.body.method || 'UPI').slice(0, 20);
  db.prepare("UPDATE bookings SET status='payment_review', payment_status='submitted', payment_method=?, payment_ref=? WHERE id=?")
    .run(method, ref, b.id);
  logEvent(b.id, 'payment_submitted', `Customer submitted UPI reference ${ref}${acc ? ` (paid to ${acc.upiId})` : ''}`, who(req));
  res.json({ ok: true, status: 'payment_review' });
});

const nextRefundNo = () => { const fy = financialYear(); return `SHT/REF/${fy}/${String(nextCounter('refund-' + fy)).padStart(5, '0')}`; };
const htmlEsc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inrS = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

// Refund / credit note for a cancelled, paid booking — self-contained HTML (emailed as an attachment and downloadable).
function refundNoteHtml(b) {
  const biz = cfg.business;
  const statusLine = { refunded: 'Refunded to your source account', processing: 'Refund initiated — crediting to your source account', manual: 'Refund approved — being processed to your original payment method', failed: 'Refund could not be auto-processed — our team will contact you' }[b.refund_status] || b.refund_status;
  const row = (k, v) => `<tr><td style="padding:6px 10px;color:#555">${htmlEsc(k)}</td><td style="padding:6px 10px;text-align:right;font-weight:600">${v}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Refund note ${htmlEsc(b.refund_no)}</title></head>
  <body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;max-width:640px;margin:0 auto;padding:24px">
    <h2 style="color:#4f2fd6;margin:0 0 2px">${htmlEsc(biz.name)} — Refund note</h2>
    <p style="margin:0 0 16px;color:#666">${htmlEsc(biz.legalName || biz.name)} · GSTIN ${htmlEsc(biz.gstin || '')}</p>
    <table style="width:100%;border-collapse:collapse;border:1px solid #eee">
      ${row('Refund note no.', htmlEsc(b.refund_no))}
      ${row('Date', htmlEsc((b.refund_at || '').slice(0, 10)))}
      ${row('Booking', htmlEsc(b.id))}
      ${row('Customer', htmlEsc(b.customer_name))}
      ${row('Amount paid', inrS(b.total))}
      ${row('Cancellation fee', '− ' + inrS(b.cancellation_fee))}
      ${row('<b>Refund amount</b>', '<b>' + inrS(b.refund_amount) + '</b>')}
      ${row('Refund mode', htmlEsc(b.refund_mode || ''))}
      ${b.refund_ref ? row('Reference', htmlEsc(b.refund_ref)) : ''}
      ${row('Status', htmlEsc(statusLine))}
    </table>
    <p style="margin:16px 0 0;color:#555;font-size:13px">A refund to your original payment method typically reflects in 5–7 working days. For any query, contact ${htmlEsc(biz.officePhone || biz.phone)} or ${htmlEsc(biz.email)}.</p>
    <p style="margin:16px 0 0;color:#999;font-size:12px">${htmlEsc(biz.name)} is a brand of ${htmlEsc(biz.legalName || 'Shubh Collection')}. This is a computer-generated refund note.</p>
  </body></html>`;
}

// Cancel a booking. If it was paid, keep a flat cancellation fee and refund the rest to the source
// (auto via Razorpay when it was a gateway payment; otherwise flagged for the office to return manually).
app.post('/api/bookings/:id/cancel', wrap(async (req, res) => {
  const b = authBooking(req);
  if (['on_trip', 'completed', 'cancelled'].includes(b.status)) throw bad('This booking can no longer be cancelled');
  const paid = b.payment_status === 'paid';
  const fee = paid ? Math.min(cfg.business.cancellationFee, b.total) : 0;
  const refundAmount = paid ? Math.max(0, b.total - fee) : 0;
  let refundStatus = 'none', refundMode = null, refundRef = null, refundNo = null, refundAt = null, refundedAt = null;

  if (paid && refundAmount > 0) {
    refundNo = nextRefundNo(); refundAt = nowIso();
    const rz = require('./razorpay');
    const viaRazorpay = /razorpay/i.test(b.payment_method || '');
    if (viaRazorpay && rz.enabled(cfg) && b.payment_ref) {
      try {
        const rf = await rz.refund(cfg, b.payment_ref, Math.round(refundAmount * 100));
        refundMode = 'Razorpay (source account)'; refundRef = rf.id;
        refundStatus = rf.status === 'processed' ? 'refunded' : 'processing';
        if (refundStatus === 'refunded') refundedAt = nowIso();
      } catch (e) { console.error('[refund] Razorpay refund failed:', e.message); refundStatus = 'failed'; refundMode = 'Razorpay (source account)'; }
    } else {
      refundStatus = 'manual'; refundMode = 'Original payment method';
    }
  }

  db.prepare(`UPDATE bookings SET status='cancelled', cancelled_at=?, cancellation_fee=?, refund_amount=?, refund_status=?, refund_mode=?, refund_ref=?, refund_no=?, refund_at=?, refunded_at=? WHERE id=?`)
    .run(nowIso(), fee, refundAmount, refundStatus, refundMode, refundRef, refundNo, refundAt, refundedAt, b.id);
  logEvent(b.id, 'cancelled', `Cancelled by ${who(req)}${req.body.reason ? ': ' + String(req.body.reason).slice(0, 200) : ''}`, who(req));
  if (paid) logEvent(b.id, 'refund', refundAmount > 0 ? `Refund note ${refundNo}: ${inrS(refundAmount)} (fee ${inrS(fee)}) — ${refundStatus}${refundRef ? ', ref ' + refundRef : ''}` : `No refund due (amount ${inrS(b.total)} ≤ fee)`, who(req));

  let emailed = false;
  if (paid && refundAmount > 0 && b.email) {
    const fresh = getBooking(b.id);
    const html = refundNoteHtml(fresh);
    const verb = refundStatus === 'refunded' ? 'has been refunded' : refundStatus === 'failed' ? 'will be refunded (our team is processing it)' : 'will be refunded';
    const text = `Dear ${b.customer_name},\n\nYour booking ${b.id} has been cancelled.\n\nAmount paid: ${inrS(b.total)}\nCancellation fee: ${inrS(fee)}\nRefund amount: ${inrS(refundAmount)} — ${verb} to your original payment method.\nRefund note: ${refundNo}${refundRef ? `\nReference: ${refundRef}` : ''}\n\nA refund to the source typically reflects in 5–7 working days. The refund note is attached.\n\n${cfg.business.name} · ${cfg.business.officePhone || cfg.business.phone}`;
    const r = await sendEmail(b.email, `Refund for cancelled booking ${b.id} — ${cfg.business.name}`, text, { html, attachments: [{ filename: `refund-${refundNo.replace(/\//g, '-')}.html`, content: html, contentType: 'text/html' }] });
    emailed = !!r.delivered;
    logEvent(b.id, 'email', `Refund note ${refundNo} emailed to the customer (${r.mode})`, 'system');
  }
  notifyOwner(`Booking cancelled ${b.id} – ${cfg.business.name}`,
    `Booking ${b.id} cancelled by ${who(req)}. ${b.customer_name}, ${b.phone}. ${bookingRoute(b)}, pickup ${istTime(b.pickup_at)}.${paid ? ` Refund ${inrS(refundAmount)} (${refundStatus})${refundNo ? `, note ${refundNo}` : ''}.` : ' (was unpaid)'}`).catch(() => {});
  res.json({ ok: true, status: 'cancelled', refund: refundStatus === 'none' ? null : { status: refundStatus, amount: refundAmount, fee, mode: refundMode, ref: refundRef, no: refundNo }, emailed });
}));

// The refund / credit note as HTML (view or download). Visible to the booking's customer or the office.
app.get('/api/bookings/:id/refund-note', wrap(async (req, res) => {
  const b = authBooking(req);
  if (!b.refund_no || b.refund_status === 'none') throw bad('No refund note for this booking');
  res.type('html').send(refundNoteHtml(b));
}));

app.get('/api/bookings/:id/invoice', (req, res) => {
  const b = authBooking(req);
  if (!b.invoice_no) throw bad('Invoice is issued after payment is confirmed');
  const fare = J(b.fare_json, {});
  const company = b.company_id ? db.prepare('SELECT name, gstin, address, state, email FROM companies WHERE id = ?').get(b.company_id) : null;
  const pos = placeOfSupply(b, company);
  const inter = pos.inter;
  // All three tax lines are shown (the unused one at 0%), like standard ride invoices
  const taxSplit = (f) => {
    const half = Math.round(f.gst * 50) / 100;
    return [
      { label: `CGST (${inter ? 0 : f.gstPct / 2}%)`, amount: inter ? 0 : half },
      { label: `SGST (${inter ? 0 : f.gstPct / 2}%)`, amount: inter ? 0 : half },
      { label: `IGST (${inter ? f.gstPct : 0}%)`, amount: inter ? f.gst : 0 },
    ];
  };
  const ex = b.extra_invoice_no ? J(b.extra_json, null) : null;
  const start = b.trip_started_at ? Date.parse(b.trip_started_at) : null;
  const trail = b.vehicle_id && start && b.trip_ended_at ? trackData(b.vehicle_id, start).trail.filter((p) => p[2] <= Date.parse(b.trip_ended_at)) : [];
  const step = Math.max(1, Math.ceil(trail.length / 300));
  const sac = sacFor(b);
  res.json({
    business: cfg.business, invoiceNo: b.invoice_no, invoiceAt: b.invoice_at, booking: serialize(b, { admin: isAdmin(req) }),
    sac: sac.code, sacDesc: sac.desc, supplierState: supplierState(), placeOfSupply: pos.state,
    // Ride receipt: actual distance (GPS) and duration when the trip is completed, else the planned values
    ride: { startedAt: b.trip_started_at, endedAt: b.trip_ended_at, km: b.actual_km ?? b.distance_km, minutes: b.actual_hours != null ? Math.round(b.actual_hours * 60) : Math.round(b.duration_min), actual: b.actual_km != null,
      path: trail.filter((_, i) => i % step === 0).map((p) => [p[0], p[1]]) },
    buyer: company ? { type: 'company', ...company } : { type: 'individual', name: b.customer_name },
    tax: taxSplit(fare),
    // Supplementary invoice for rental extra km / hours
    extra: ex ? { invoiceNo: b.extra_invoice_no, invoiceAt: b.extra_invoice_at, status: b.extra_status, lines: ex.lines, subtotal: ex.subtotal, gstPct: ex.gstPct, gst: ex.gst, roundOff: ex.roundOff, total: ex.total, tax: taxSplit(ex) } : null,
  });
});

function trackData(vehicleId, sinceMs) {
  const last = db.prepare('SELECT lat, lng, speed, heading, ts FROM gps_pings WHERE vehicle_id = ? ORDER BY ts DESC LIMIT 1').get(vehicleId);
  const trail = db.prepare('SELECT lat, lng, ts, speed FROM gps_pings WHERE vehicle_id = ? AND ts >= ? ORDER BY ts LIMIT 5000').all(vehicleId, sinceMs);
  let km = 0;
  for (let i = 1; i < trail.length; i++) km += geo.haversineKm(trail[i - 1], trail[i]);
  return { last, live: !!(last && Date.now() - last.ts < 3 * 60000), trail: trail.map((p) => [p.lat, p.lng, p.ts, p.speed]), trailKm: Math.round(km * 10) / 10 };
}
const etaMin = (a, b) => Math.round(((geo.haversineKm(a, b) * 1.35) / 25) * 60);

app.get('/api/bookings/:id/track', (req, res) => {
  const b = authBooking(req);
  const base = { status: b.status, pickup: { lat: b.pickup_lat, lng: b.pickup_lng, name: b.pickup_name }, drop: { lat: b.drop_lat, lng: b.drop_lng, name: b.drop_name }, route: J(b.route_json, {}).geometry || [], stops: J(b.route_json, {}).stops || [] };
  if (!b.vehicle_id || !['assigned', 'on_trip', 'completed'].includes(b.status)) return res.json({ ...base, vehicle: null, message: 'Live tracking starts once a cab is assigned to your booking.' });
  const v = db.prepare('SELECT number, model, color, driver_name, driver_phone FROM vehicles WHERE id = ?').get(b.vehicle_id);
  const since = b.trip_started_at ? Date.parse(b.trip_started_at) - 30 * 60000 : Date.now() - 60 * 60000;
  const until = b.trip_ended_at ? Date.parse(b.trip_ended_at) : Infinity;
  const t = trackData(b.vehicle_id, since);
  if (until !== Infinity) t.trail = t.trail.filter((p) => p[2] <= until);
  let eta = null;
  if (t.last && b.status === 'assigned') eta = { to: 'pickup', min: etaMin(t.last, base.pickup) };
  if (t.last && b.status === 'on_trip') eta = { to: 'drop', min: etaMin(t.last, base.drop) };
  res.json({ ...base, vehicle: { number: v.number, model: v.model, color: v.color, driverName: v.driver_name, driverPhone: b.status === 'completed' ? null : v.driver_phone }, ...(b.status === 'completed' ? { last: null, live: false, trail: t.trail, trailKm: t.trailKm } : t), eta });
});

// ---------- Shareable live-tracking link (like a bus tracker) ----------
// Every booking (ride) gets its own unguessable link. It works without login, so the customer can forward it to
// family, and the company travel desk / owner can watch the cab. It shows the cab only from LIVE_LINK_LEAD_MIN
// (20) minutes before pickup until the trip is completed or cancelled; outside that window it shows no location.
function ensureShareToken(b) {
  if (b.share_token) return b.share_token;
  const t = sec.token(16); // 128-bit
  db.prepare('UPDATE bookings SET share_token = ? WHERE id = ? AND share_token IS NULL').run(t, b.id);
  return db.prepare('SELECT share_token FROM bookings WHERE id = ?').get(b.id).share_token;
}
const baseUrl = (req) => cfg.publicUrl || (req ? `${req.protocol}://${req.get('host')}` : `http://localhost:${cfg.port}`);
const liveUrl = (b, req) => `${baseUrl(req)}/#/live/${ensureShareToken(b)}`;
function liveWindow(b, now = Date.now()) {
  const pickup = Date.parse(b.pickup_at);
  const from = pickup - cfg.liveLeadMin * 60000;
  const f = J(b.fare_json, {});
  const tripMin = b.trip_type === 'rental' ? (f.packageHours || 12) * 60 : b.trip_type === 'roundtrip' ? (b.days || 1) * 24 * 60 : (b.duration_min || 60);
  const hardEnd = Math.max(pickup, b.trip_started_at ? Date.parse(b.trip_started_at) : 0) + tripMin * 60000 + 12 * 3600000; // safety stop if never completed
  let state;
  if (b.status === 'cancelled') state = 'cancelled';
  else if (b.status === 'completed' || b.trip_ended_at) state = 'ended';
  else if (!['confirmed', 'assigned', 'on_trip'].includes(b.status)) state = 'unconfirmed';
  else if (b.status !== 'on_trip' && now < from) state = 'scheduled';
  else if (now > hardEnd) state = 'ended';
  else state = 'active';
  return { state, activeFrom: new Date(from).toISOString() };
}
const istTime = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true, day: 'numeric', month: 'short' });

// --- Event notifications (owner + customer) across the booking lifecycle. WhatsApp first (SMS fallback) + email;
// everything logs to console until a WhatsApp/SMS gateway and SMTP are configured. ---
function ownerContacts() { return { phone: V.normPhone(cfg.ownerAlertPhone || cfg.business.phone), email: cfg.ownerAlertEmail || cfg.business.email }; }
async function notifyOwner(subject, text, tpl = null) {
  const { phone, email } = ownerContacts();
  await Promise.allSettled([
    V.validPhone(phone) ? sendToPhone(phone, text, tpl) : null,
    V.validEmail(email) ? sendEmail(email, subject, text) : null,
  ].filter(Boolean));
}
async function notifyCustomer(b, subject, text) {
  await Promise.allSettled([
    b.phone ? sendToPhone(V.normPhone(b.phone), text) : null,
    V.validEmail(b.email) ? sendEmail(b.email, subject, text) : null,
  ].filter(Boolean));
}
const bookingRoute = (b) => (b.drop_name ? `${b.pickup_name} → ${b.drop_name}` : b.pickup_name);
// Owner + customer messages when a booking becomes confirmed (payment verified or company-billed).
function notifyBookingConfirmed(b) {
  const when = istTime(b.pickup_at), route = bookingRoute(b);
  notifyCustomer(b, `Booking confirmed – ${b.id}`,
    `Your ${cfg.business.name} booking ${b.id} is confirmed. ${route}, pickup ${when}. Fare ${inrS(b.total)}${b.invoice_no ? `, invoice ${b.invoice_no}` : ''}. Manage your trip: ${baseUrl()}/#/booking/${b.id}`).catch(() => {});
  notifyOwner(`New booking ${b.id} – ${cfg.business.name}`,
    `New confirmed booking ${b.id}: ${b.customer_name}, ${b.phone}. ${route}. Pickup ${when}. ${inrS(b.total)} (${b.payment_status}${b.payment_method ? ', ' + b.payment_method : ''}).`).catch(() => {});
}

// Send the link by SMS + WhatsApp (+ email) to the customer, the company travel desk (B2B) and the owner
// The live-link message and who gets it: customer, company travel desk (B2B) and the owner
function liveMessage(b, req) {
  const url = liveUrl(b, req);
  const v = b.vehicle_id ? db.prepare('SELECT number, model, driver_name FROM vehicles WHERE id = ?').get(b.vehicle_id) : null;
  const w = liveWindow(b);
  const cab = v ? `${v.model} ${v.number}${v.driver_name ? `, driver ${v.driver_name}` : ''}` : 'cab details shared soon';
  const text = `${cfg.business.name}: track your cab live for booking ${b.id} – ${cab}. Pickup ${istTime(b.pickup_at)} from ${b.pickup_name}. ${url} (active from ${istTime(w.activeFrom)} until the trip ends)`;
  const phones = new Map(); // phone → who
  if (b.phone) phones.set(V.normPhone(b.phone), 'customer');
  if (b.company_id) for (const m of db.prepare("SELECT phone_enc FROM company_members WHERE company_id = ? AND role = 'admin'").all(b.company_id)) { const p = decPII(m.phone_enc); if (p && !phones.has(p)) phones.set(p, 'company'); }
  const ownerPhone = V.normPhone(cfg.ownerAlertPhone || cfg.business.phone);
  if (V.validPhone(ownerPhone) && !phones.has(ownerPhone)) phones.set(ownerPhone, 'owner');
  // Variables for the approved WhatsApp template "live_tracking_link": {{1}} booking, {{2}} cab, {{3}} pickup time & place, {{4}} link
  const tpl = { name: cfg.whatsappMeta.templates.live, params: [b.id, cab, `${istTime(b.pickup_at)} from ${b.pickup_name}`, url] };
  return { url, text, tpl, phones };
}

// Send by WhatsApp (SMS only as fallback) + email
async function sendLiveLink(id, by, req) {
  const b = getBooking(id);
  const { url, text, tpl, phones } = liveMessage(b, req);
  const emails = [...new Set([b.email, cfg.ownerAlertEmail || cfg.business.email].filter((e) => V.validEmail(e)))];
  const results = (await Promise.all([
    ...[...phones.keys()].map((p) => sendToPhone(p, text, tpl)),
    ...emails.map((e) => sendEmail(e, `${cfg.business.name} – live tracking for booking ${b.id}`, text).then((r) => [r])),
  ])).flat();
  db.prepare('UPDATE bookings SET live_sent_at = ? WHERE id = ?').run(nowIso(), b.id);
  const channels = [...new Set(results.filter((r) => r.mode !== 'console').map((r) => r.channel))];
  logEvent(b.id, 'live_link', `Live tracking link sent${channels.length ? ` by ${channels.join(' + ')}` : ' (test mode – no WhatsApp/SMS account connected yet)'} to ${[...new Set(phones.values())].join(', ')}${emails.length ? ' and email' : ''}`, by || 'system');
  return { url, recipients: phones.size + emails.length, results };
}
// Auto-send once: when the cab is assigned and pickup is within the lead window (or the trip has started)
function maybeSendLive(id, by, req, started = false) {
  const b = getBooking(id);
  if (b.live_sent_at || !b.vehicle_id || !['confirmed', 'assigned', 'on_trip'].includes(b.status)) return;
  if (!started && Date.parse(b.pickup_at) - cfg.liveLeadMin * 60000 > Date.now()) return;
  sendLiveLink(id, by, req).catch((e) => console.error('Live link send failed', b.id, e.message));
}
function dispatchLiveLinks() {
  const soon = new Date(Date.now() + cfg.liveLeadMin * 60000).toISOString();
  const rows = db.prepare("SELECT id FROM bookings WHERE status IN ('assigned','on_trip') AND vehicle_id IS NOT NULL AND live_sent_at IS NULL AND pickup_at <= ? AND pickup_at >= ?")
    .all(soon, new Date(Date.now() - 12 * 3600000).toISOString());
  for (const r of rows) maybeSendLive(r.id, 'system');
}

// Public live view (no login; the token is the key). Shows no personal data of the customer.
app.get('/api/live/:token', (req, res) => {
  rateLimit('live:' + req.ip, 120, 60000);
  const tok = String(req.params.token || '');
  if (!/^[a-f0-9]{32}$/.test(tok)) throw new HttpError(404, 'This tracking link is not valid');
  const row = db.prepare('SELECT * FROM bookings WHERE share_token = ?').get(tok);
  if (!row) throw new HttpError(404, 'This tracking link is not valid');
  const b = hydrate(row);
  const w = liveWindow(b);
  const f = J(b.fare_json, {});
  const v = b.vehicle_id ? db.prepare('SELECT number, model, color, driver_name FROM vehicles WHERE id = ?').get(b.vehicle_id) : null;
  const out = {
    bookingId: b.id, state: w.state, activeFrom: w.activeFrom, status: b.status, statusLabel: STATUS_LABELS[b.status],
    pickupAt: b.pickup_at, pickup: { name: b.pickup_name, lat: b.pickup_lat, lng: b.pickup_lng },
    drop: { name: b.drop_name, lat: b.drop_lat, lng: b.drop_lng }, rental: b.trip_type === 'rental' ? f.packageLabel : null,
    route: J(b.route_json, {}).geometry || [], stops: (J(b.route_json, {}).stops || []).map(({ name, lat, lng }) => ({ name, lat, lng })), business: { name: cfg.business.name, phone: cfg.business.phone },
    vehicle: v ? { number: v.number, model: v.model, color: v.color, driverName: (v.driver_name || '').split(' ')[0] } : null,
  };
  if (w.state === 'active' && v) {
    const since = b.trip_started_at ? Date.parse(b.trip_started_at) : Date.parse(w.activeFrom);
    const t = trackData(b.vehicle_id, since);
    out.last = t.last; out.live = t.live; out.trail = t.trail.map((p) => [p[0], p[1]]); out.trailKm = t.trailKm;
    if (t.last) out.eta = b.status === 'on_trip' ? { to: 'drop', min: etaMin(t.last, out.drop) } : { to: 'pickup', min: etaMin(t.last, out.pickup) };
  }
  res.set('Cache-Control', 'no-store');
  res.json(out);
});

// Office: send / resend the live link now
app.post('/api/admin/bookings/:id/send-live', requireAdmin, wrap(async (req, res) => {
  const b = getBooking(req.params.id);
  if (['cancelled', 'completed'].includes(b.status)) throw bad('This trip is over – the live link is no longer active');
  const r = await sendLiveLink(b.id, who(req), req);
  res.json({ ok: true, url: r.url, recipients: r.recipients });
}));

// After the trip: email the customer a ride receipt (payment summary) with the link to the GST invoice
async function sendRideReceipt(id, req) {
  const b = getBooking(id);
  if (!V.validEmail(b.email)) return;
  const f = J(b.fare_json, {});
  const exTotal = b.extra_status && b.extra_status !== 'none' ? b.extra_total : 0;
  const mins = b.actual_hours != null ? Math.round(b.actual_hours * 60) : Math.round(b.duration_min);
  const km = (b.actual_km ?? b.distance_km ?? 0).toFixed(2);
  const paid = b.billing === 'company' ? 'Company account (monthly statement)' : (b.payment_method || 'UPI');
  const text = [
    `${cfg.business.name} – Payment Summary`, '',
    `Ride ID: ${b.id}`, `Time of ride: ${istTime(b.trip_started_at || b.pickup_at)}`, `Total: ₹${(f.total + exTotal).toFixed(2)}`,
    `Distance: ${km} km · Duration: ${mins} mins`, '',
    `From: ${b.pickup_name}`, `To: ${b.trip_type === 'rental' && b.drop_name === b.pickup_name ? 'Local use within Delhi NCR' : b.drop_name}`, '',
    'Bill details',
    `${b.trip_type === 'rental' ? `Rental charge (${f.packageLabel})` : 'Ride charge'}: ₹${Number(f.total).toFixed(2)}`,
    exTotal ? `Extra km / hours: ₹${Number(exTotal).toFixed(2)}${b.extra_status === 'due' ? ' (due)' : ''}` : null,
    `Total amount (inclusive of taxes): ₹${(f.total + exTotal).toFixed(2)}`, '',
    `You paid using: ${paid}`, '',
    `GST tax invoice: ${baseUrl(req)}/#/invoice/${b.id}`, '', `Thank you for riding with ${cfg.business.name}.`,
  ].filter((l) => l !== null).join('\n');
  await sendEmail(b.email, `${cfg.business.name} ride receipt – ${b.id}`, text);
  logEvent(b.id, 'receipt', 'Ride receipt with invoice link emailed to the customer', 'system');
}

// Free WhatsApp: rides whose live link is due now (pickup within 20 min, or on trip) and not yet shared by the owner
// from their own WhatsApp. The dashboard shows one-tap "Send on WhatsApp" buttons (wa.me) for each recipient.
app.get('/api/admin/live-due', requireAdmin, (req, res) => {
  const soon = new Date(Date.now() + cfg.liveLeadMin * 60000).toISOString();
  const rows = db.prepare("SELECT * FROM bookings WHERE status IN ('assigned','on_trip') AND vehicle_id IS NOT NULL AND live_wa_at IS NULL AND (pickup_at <= ? OR status = 'on_trip') AND pickup_at >= ? ORDER BY pickup_at")
    .all(soon, new Date(Date.now() - 12 * 3600000).toISOString()).map(hydrate);
  res.json({ whatsapp: whatsappMode(), leadMin: cfg.liveLeadMin, rides: rows.map((b) => {
    const m = liveMessage(b, req);
    return { id: b.id, pickupAt: b.pickup_at, pickup: b.pickup_name, customer: b.customer_name, status: b.status, autoSentAt: b.live_sent_at, text: m.text, url: m.url,
      recipients: [...m.phones].filter(([, who]) => who !== 'owner').map(([phone, who]) => ({ phone, who })) };
  }) });
});
app.post('/api/admin/bookings/:id/whatsapp-shared', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  db.prepare('UPDATE bookings SET live_wa_at = COALESCE(live_wa_at, ?) WHERE id = ?').run(nowIso(), b.id);
  logEvent(b.id, 'live_link', `Live tracking link shared on WhatsApp by the office${req.body.to ? ` (${String(req.body.to).slice(0, 20)})` : ''}`, who(req));
  res.json({ ok: true });
});
// Message + recipients for any booking (used by the "📲 WhatsApp" button in the bookings list)
app.get('/api/admin/bookings/:id/live-message', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  const m = liveMessage(b, req);
  res.json({ text: m.text, url: m.url, recipients: [...m.phones].filter(([, w]) => w !== 'owner').map(([phone, w]) => ({ phone, who: w })) });
});

// ---------- GPS ingestion ----------
function savePing(v, p) {
  const lat = Number(p.lat), lng = Number(p.lng ?? p.lon);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) throw bad('Invalid GPS coordinates');
  let ts = p.ts ?? p.timestamp;
  ts = ts == null ? Date.now() : /^\d+(\.\d+)?$/.test(String(ts)) ? (Number(ts) < 1e12 ? Number(ts) * 1000 : Number(ts)) : Date.parse(ts);
  if (!isFinite(ts) || ts > Date.now() + 5 * 60000) ts = Date.now();
  db.prepare('INSERT INTO gps_pings(vehicle_id, lat, lng, speed, heading, ts) VALUES (?,?,?,?,?,?)')
    .run(v.id, lat, lng, p.speed == null ? null : Number(p.speed), p.heading == null ? (p.bearing == null ? null : Number(p.bearing)) : Number(p.heading), Math.round(ts));
}

// JSON API for GPS devices / vendor webhooks: POST /api/gps/ping  (header X-Device-Key)
app.post('/api/gps/ping', (req, res) => {
  if (!sec.safeEqual(req.get('x-device-key') || '', cfg.gpsDeviceKey)) throw new HttpError(401, 'Invalid device key');
  const items = Array.isArray(req.body) ? req.body : [req.body];
  let saved = 0;
  for (const p of items.slice(0, 500)) {
    const v = db.prepare('SELECT id FROM vehicles WHERE (gps_device_id = ? OR number = ?) AND active = 1').get(String(p.deviceId || ''), V.normVehicle(p.vehicleNumber));
    if (!v) continue;
    savePing(v, p); saved++;
  }
  res.json({ ok: true, saved });
});

// OsmAnd protocol (Traccar Client app on driver's phone, or Traccar server forwarding): /gps/osmand?id=dzire01&lat=..&lon=..&timestamp=..&speed=..(knots)&bearing=..
app.all('/gps/osmand', (req, res) => {
  const p = { ...req.query, ...(typeof req.body === 'object' ? req.body : {}) };
  const loc = p.location?.coords ? { id: p.device_id, lat: p.location.coords.latitude, lon: p.location.coords.longitude, speed: p.location.coords.speed, bearing: p.location.coords.heading, timestamp: p.location.timestamp, mps: true } : p;
  const v = db.prepare('SELECT id FROM vehicles WHERE gps_device_id = ? AND active = 1').get(String(loc.id || p.deviceid || ''));
  if (!v) return res.status(404).send('Unknown device');
  const speed = loc.speed == null ? null : loc.mps ? Number(loc.speed) * 3.6 : Number(loc.speed) * 1.852;
  savePing(v, { lat: loc.lat, lng: loc.lon, ts: loc.timestamp, speed, bearing: loc.bearing });
  res.send('OK');
});

// ---------- admin ----------
app.post('/api/admin/login', (req, res) => {
  const username = String(req.body.username || 'owner').trim().toLowerCase() || 'owner';
  rateLimit('admin:' + req.ip, 10, 600000);
  rateLimit('adminuser:' + username, 10, 600000);
  let acc = null;
  if (username === 'owner') { if (sec.verifyPassword(req.body.password || '', setting('owner_pw_hash'))) acc = loadAccount('owner'); }
  else {
    const s = db.prepare('SELECT * FROM staff WHERE username = ?').get(username);
    if (s && s.active && sec.verifyPassword(req.body.password || '', s.password_hash)) acc = loadAccount(String(s.id));
  }
  if (!acc) { audit(req, 'login_failed', 'wrong username or password', username); throw new HttpError(401, 'Wrong username or password'); }
  if (acc.totp) {
    if (!req.body.code) { const e = new HttpError(401, 'Enter the 6-digit code from your authenticator app'); e.extra = { need2fa: true }; throw e; }
    const step = sec.totpVerify(acc.totp, String(req.body.code).trim(), acc.totpLast);
    if (!step) { audit(req, 'login_failed', 'wrong 2-step code', username); const e = new HttpError(401, 'Wrong or expired authenticator code'); e.extra = { need2fa: true }; throw e; }
    saveTotp(acc, { last: step });
  }
  if (acc.role === 'staff') db.prepare('UPDATE staff SET last_login_at = ? WHERE id = ?').run(nowIso(), acc.id);
  audit(req, 'login', acc.totp ? 'with 2-step code' : 'password only', acc.username);
  const exp = Date.now() + 12 * 3600000;
  res.json({ token: `${exp}.${acc.uid}.${signAdmin(exp, acc)}`, user: { username: acc.username, name: acc.name, role: acc.role } });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  const acc = loadAccount(req.admin.uid);
  res.json({ ...req.admin, twoFactor: !!acc.totp });
});

// 2-step login setup for the logged-in account: setup → scan QR → enable with a code
app.post('/api/admin/2fa/setup', requireAdmin, wrap(async (req, res) => {
  const acc = loadAccount(req.admin.uid);
  if (acc.totp) throw bad('2-step login is already on');
  const secret = sec.totpSecret();
  saveTotp(acc, { pending: secret });
  const label = encodeURIComponent(`${cfg.business.name}:${acc.username}`);
  const url = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(cfg.business.name)}&algorithm=SHA1&digits=6&period=30`;
  res.json({ secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
}));
app.post('/api/admin/2fa/enable', requireAdmin, (req, res) => {
  const acc = loadAccount(req.admin.uid);
  if (!acc.totpPending) throw bad('Start the setup first');
  const step = sec.totpVerify(acc.totpPending, String(req.body.code || '').trim());
  if (!step) throw bad('Code did not match. Check the phone clock and try the newest code.');
  saveTotp(acc, { secret: acc.totpPending, pending: null, last: step });
  audit(req, '2fa_enabled');
  res.json({ ok: true });
});
app.post('/api/admin/2fa/disable', requireAdmin, (req, res) => {
  const acc = loadAccount(req.admin.uid);
  if (!acc.totp) return res.json({ ok: true });
  if (!sec.totpVerify(acc.totp, String(req.body.code || '').trim(), acc.totpLast)) throw bad('Enter a current code from your authenticator app to turn 2-step login off');
  saveTotp(acc, { secret: null, pending: null, last: 0 });
  audit(req, '2fa_disabled');
  res.json({ ok: true });
});

app.post('/api/admin/password', requireAdmin, (req, res) => {
  const owner = req.admin.role === 'owner';
  const current = owner ? setting('owner_pw_hash') : db.prepare('SELECT password_hash FROM staff WHERE id = ?').get(Number(req.admin.uid)).password_hash;
  if (!sec.verifyPassword(req.body.current || '', current)) throw bad('Current password is wrong');
  if (String(req.body.next || '').length < (owner ? 12 : 10)) throw bad(`New password must be at least ${owner ? 12 : 10} characters`);
  if (owner) setSetting('owner_pw_hash', sec.hashPassword(req.body.next));
  else db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(sec.hashPassword(req.body.next), Number(req.admin.uid));
  audit(req, 'password_changed');
  res.json({ ok: true, relogin: true });
});

// Staff management (owner only)
app.get('/api/admin/staff', requireOwner, (req, res) => {
  res.json(db.prepare('SELECT id, username, name, active, created_at, last_login_at, totp_secret IS NOT NULL AS twoFactor FROM staff ORDER BY active DESC, username').all());
});
app.post('/api/admin/staff', requireOwner, (req, res) => {
  const b = req.body || {};
  const username = String(b.username || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9._-]{2,30}$/.test(username) || username === 'owner') throw bad('Username: 3–31 letters/digits, starting with a letter (not "owner")');
  const name = String(b.name || '').trim().slice(0, 60);
  const ex = db.prepare('SELECT * FROM staff WHERE username = ?').get(username);
  if (b.password && String(b.password).length < 10) throw bad('Password must be at least 10 characters');
  if (!ex) {
    if (!b.password) throw bad('Set a password for the new staff member');
    if (!name) throw bad('Enter the staff member\'s name');
    db.prepare('INSERT INTO staff (username, name, password_hash) VALUES (?,?,?)').run(username, name, sec.hashPassword(b.password));
    audit(req, 'staff_added', username);
  } else {
    db.prepare('UPDATE staff SET name = ?, active = ? WHERE id = ?').run(name || ex.name, b.active === false ? 0 : 1, ex.id);
    if (b.password) db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(sec.hashPassword(b.password), ex.id);
    if (b.reset2fa) db.prepare('UPDATE staff SET totp_secret = NULL, totp_pending = NULL, totp_last = 0 WHERE id = ?').run(ex.id);
    audit(req, 'staff_updated', `${username}${b.active === false ? ' disabled' : ''}${b.password ? ' password reset' : ''}${b.reset2fa ? ' 2-step reset' : ''}`);
  }
  res.json({ ok: true });
});
app.get('/api/admin/audit', requireOwner, (req, res) => {
  res.json(db.prepare('SELECT at, actor, action, detail, ip FROM audit_log ORDER BY id DESC LIMIT 300').all());
});

// ---------- B2B: companies (owner side) ----------
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const monthOk = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? m : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7));
function addMember(companyId, name, phone, role) {
  if (!V.validPhone(phone)) throw bad('Enter a valid 10-digit mobile number for the employee');
  const ph = phoneHash(phone);
  const ex = db.prepare('SELECT * FROM company_members WHERE phone_hash = ?').get(ph);
  if (ex && ex.company_id !== companyId) throw bad('This mobile number is already linked to another company');
  const r = role === 'admin' ? 'admin' : 'booker';
  if (ex) db.prepare('UPDATE company_members SET role = ?, name_enc = COALESCE(?, name_enc) WHERE id = ?').run(r, name ? encPII(name) : null, ex.id);
  else db.prepare('INSERT INTO company_members (company_id, phone_hash, name_enc, phone_enc, role) VALUES (?,?,?,?,?)').run(companyId, ph, encPII(String(name || '').slice(0, 80)), encPII(V.normPhone(phone)), r);
}
const membersOf = (companyId) => db.prepare('SELECT m.*, (SELECT COUNT(*) FROM customers c WHERE c.phone_hash = m.phone_hash AND c.verified = 1) AS registered FROM company_members m WHERE company_id = ? ORDER BY role, id').all(companyId)
  .map((m) => ({ id: m.id, name: decPII(m.name_enc), phone: decPII(m.phone_enc), role: m.role, registered: !!m.registered, addedAt: m.added_at }));
// Monthly statement: every invoice (trip + rental extras) billed to the company in that month (IST)
function companyStatement(companyId, month, onlyPhoneHash = null) {
  const rows = db.prepare(`SELECT * FROM bookings WHERE company_id = ? AND billing = 'company' AND status <> 'cancelled' AND (? IS NULL OR phone_hash = ?)
    AND (${istMonth('invoice_at')} = ? OR ${istMonth('extra_invoice_at')} = ?) ORDER BY invoice_at`).all(companyId, onlyPhoneHash, onlyPhoneHash, month, month).map(hydrate);
  const lines = [];
  for (const b of rows) {
    const base = { bookingId: b.id, employee: b.customer_name, pickupAt: b.pickup_at, route: b.trip_type === 'rental' ? `Rental ${J(b.fare_json, {}).packageLabel} from ${b.pickup_name}` : `${b.pickup_name} → ${b.drop_name}` };
    if (b.invoice_no && monthOk(String(new Date(Date.parse(b.invoice_at) + 330 * 60000).toISOString()).slice(0, 7)) === month) lines.push({ ...base, invoiceNo: b.invoice_no, invoiceAt: b.invoice_at, kind: 'Trip', amount: b.total });
    if (b.extra_invoice_no && b.extra_status === 'billed' && new Date(Date.parse(b.extra_invoice_at) + 330 * 60000).toISOString().slice(0, 7) === month) lines.push({ ...base, invoiceNo: b.extra_invoice_no, invoiceAt: b.extra_invoice_at, kind: 'Rental extras', amount: b.extra_total });
  }
  const st = db.prepare('SELECT * FROM company_statements WHERE company_id = ? AND month = ?').get(companyId, month);
  return { month, lines, total: lines.reduce((s, l) => s + l.amount, 0), trips: rows.length, paidAt: st?.paid_at || null, paidRef: st?.paid_ref || null };
}
const companyOut = (co) => ({ id: co.id, name: co.name, gstin: co.gstin, address: co.address, state: co.state, email: co.email, phone: co.phone, creditLimit: co.credit_limit, active: !!co.active, unpaid: companyUnpaid(co.id) });

app.get('/api/admin/companies', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM companies ORDER BY active DESC, name').all().map((co) => ({ ...companyOut(co), members: db.prepare('SELECT COUNT(*) c FROM company_members WHERE company_id = ?').get(co.id).c })));
});
app.post('/api/admin/companies', requireOwner, (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 120);
  if (name.length < 2) throw bad('Enter the company name');
  const gstin = String(b.gstin || '').trim().toUpperCase();
  if (gstin && !GSTIN_RE.test(gstin)) throw bad('GSTIN format looks wrong (15 characters, e.g. 07ABCDE1234F1Z5)');
  if (b.email && !V.validEmail(b.email)) throw bad('Enter a valid billing email');
  const credit = Math.max(0, Math.min(10000000, parseInt(b.creditLimit, 10) || 0));
  const vals = [name, gstin || null, String(b.address || '').slice(0, 300) || null, String(b.state || '').slice(0, 40) || null, b.email ? String(b.email).trim().toLowerCase() : null, b.phone ? V.normPhone(b.phone) : null, credit, b.active === false ? 0 : 1];
  let id = Number(b.id) || null;
  tx(() => {
    if (id) { if (!db.prepare('SELECT 1 FROM companies WHERE id = ?').get(id)) throw new HttpError(404, 'Company not found'); db.prepare('UPDATE companies SET name=?, gstin=?, address=?, state=?, email=?, phone=?, credit_limit=?, active=? WHERE id=?').run(...vals, id); }
    else id = Number(db.prepare('INSERT INTO companies (name, gstin, address, state, email, phone, credit_limit, active) VALUES (?,?,?,?,?,?,?,?)').run(...vals).lastInsertRowid);
    if (b.adminPhone) addMember(id, b.adminName, b.adminPhone, 'admin');
  });
  audit(req, b.id ? 'company_updated' : 'company_added', `${name}${b.adminPhone ? ' (travel desk admin set)' : ''}`);
  res.json({ ok: true, id });
});
app.get('/api/admin/companies/:id', requireAdmin, (req, res) => {
  const co = db.prepare('SELECT * FROM companies WHERE id = ?').get(Number(req.params.id));
  if (!co) throw new HttpError(404, 'Company not found');
  res.json({ ...companyOut(co), membersList: membersOf(co.id), statement: companyStatement(co.id, monthOk(req.query.month)) });
});
app.post('/api/admin/companies/:id/members', requireOwner, (req, res) => {
  const co = db.prepare('SELECT id, name FROM companies WHERE id = ?').get(Number(req.params.id));
  if (!co) throw new HttpError(404, 'Company not found');
  addMember(co.id, req.body.name, req.body.phone, req.body.role);
  audit(req, 'company_member_added', `${co.name}: ${req.body.role === 'admin' ? 'admin' : 'employee'} …${V.normPhone(req.body.phone).slice(-4)}`);
  res.json({ ok: true });
});
app.delete('/api/admin/companies/:id/members/:mid', requireOwner, (req, res) => {
  db.prepare('DELETE FROM company_members WHERE id = ? AND company_id = ?').run(Number(req.params.mid), Number(req.params.id));
  audit(req, 'company_member_removed', `company ${req.params.id}`);
  res.json({ ok: true });
});
app.post('/api/admin/companies/:id/statement-paid', requireOwner, (req, res) => {
  const co = db.prepare('SELECT id, name FROM companies WHERE id = ?').get(Number(req.params.id));
  if (!co) throw new HttpError(404, 'Company not found');
  const month = monthOk(req.body.month);
  db.prepare('INSERT INTO company_statements (company_id, month, paid_at, paid_ref) VALUES (?,?,?,?) ON CONFLICT(company_id, month) DO UPDATE SET paid_at = excluded.paid_at, paid_ref = excluded.paid_ref')
    .run(co.id, month, nowIso(), String(req.body.ref || '').slice(0, 40) || null);
  audit(req, 'statement_paid', `${co.name} ${month}`);
  res.json({ ok: true });
});

// ---------- B2B: company portal (employees / travel desk) ----------
function requireMember(req, res, next) {
  const c = customerOf(req);
  if (!c) return next(new HttpError(401, 'Please log in first'));
  req.member = membershipOf(c);
  if (!req.member) return next(new HttpError(403, 'Your mobile number is not on a company account'));
  next();
}
const requireCompanyAdmin = (req, res, next) => requireMember(req, res, (e) => (e ? next(e) : req.member.role !== 'admin' ? next(new HttpError(403, 'Only your company travel desk (admin) can do this')) : next()));

app.get('/api/company', requireMember, (req, res) => {
  const co = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.member.company_id);
  const admin = req.member.role === 'admin';
  res.json({ company: companyOut(co), role: req.member.role, members: admin ? membersOf(co.id) : null,
    statement: companyStatement(co.id, monthOk(req.query.month), admin ? null : req.customer.phone_hash) });
});
app.post('/api/company/members', requireCompanyAdmin, (req, res) => {
  addMember(req.member.company_id, req.body.name, req.body.phone, req.body.role);
  res.json({ ok: true });
});
app.delete('/api/company/members/:mid', requireCompanyAdmin, (req, res) => {
  const m = db.prepare('SELECT * FROM company_members WHERE id = ? AND company_id = ?').get(Number(req.params.mid), req.member.company_id);
  if (!m) throw new HttpError(404, 'Employee not found');
  if (m.id === req.member.id) throw bad('You cannot remove yourself');
  db.prepare('DELETE FROM company_members WHERE id = ?').run(m.id);
  res.json({ ok: true });
});

// --- Driver settlement helpers ---
// Suggested driver payout for a trip = fare × (this car's payout % or the business default).
function defaultPayout(b, v) {
  const pct = v && v.payout_pct != null ? v.payout_pct : cfg.business.driverPayoutPct;
  return Math.max(0, Math.round((b.total * pct) / 100));
}
// Who received the fare money: company-billed → company; a cash payment → the driver; otherwise online (to the business).
function defaultPayMode(b) {
  if (b.billing === 'company') return 'company';
  if (/cash/i.test(b.payment_method || '')) return 'cash';
  return 'online';
}
// Per-trip settlement balance (owner's view): + = business owes the driver; − = driver owes the business.
// Online/company: business holds the fare, so it owes the driver the payout. Cash: the driver holds the fare, so they owe the business its share (fare − payout).
const tripBalance = (total, payout, payMode) => (payMode === 'cash' ? -(total - payout) : payout);

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const by = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM bookings GROUP BY status').all().map((r) => [r.status, r.c]));
  const revenue = db.prepare("SELECT COALESCE(SUM(total),0) s FROM bookings WHERE payment_status='paid' AND status <> 'cancelled'").get().s;
  const today = db.prepare("SELECT COUNT(*) c FROM bookings WHERE date(pickup_at, 'localtime') = date('now','localtime') AND status NOT IN ('cancelled','otp_pending')").get().c;
  res.json({ byStatus: by, revenue, todayTrips: today, vehicles: db.prepare('SELECT COUNT(*) c FROM vehicles WHERE active=1').get().c });
});

app.get('/api/admin/bookings', requireAdmin, (req, res) => {
  // Names and mobiles are encrypted in the DB, so search runs on decrypted rows in memory (fine for a small fleet).
  const q = String(req.query.q || '').trim().toLowerCase();
  const st = String(req.query.status || '');
  const rows = db.prepare(`SELECT * FROM bookings WHERE (? = '' OR status = ?) ORDER BY created_at DESC LIMIT 2000`).all(st, st).map(hydrate)
    .filter((b) => !q || b.id.toLowerCase().includes(q) || String(b.customer_name || '').toLowerCase().includes(q) || String(b.phone || '').includes(q))
    .slice(0, 200);
  res.json(rows.map((b) => serialize(b, { admin: true })));
});

app.post('/api/admin/bookings/:id/confirm-payment', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  if (b.status === 'otp_pending' && !req.body.force) throw bad('Customer has not verified OTP yet');
  if (b.status === 'cancelled') throw bad('Booking is cancelled');
  if (b.status === 'otp_pending') { db.prepare("UPDATE bookings SET status='payment_pending', otp_verified_at=? WHERE id=?").run(nowIso(), b.id); logEvent(b.id, 'otp', 'Verification done on call', who(req)); }
  const inv = confirmPayment(getBooking(b.id), req.body.method || b.payment_method || 'UPI', req.body.ref ? String(req.body.ref).toUpperCase() : null, req.admin.username);
  res.json({ ok: true, invoiceNo: inv });
});

app.post('/api/admin/bookings/:id/reject-payment', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  if (b.status !== 'payment_review') throw bad('No payment under review');
  db.prepare("UPDATE bookings SET status='payment_pending', payment_status='unpaid', payment_ref=NULL WHERE id=?").run(b.id);
  logEvent(b.id, 'payment_rejected', 'Payment not found – customer asked to pay again' + (req.body.reason ? `: ${String(req.body.reason).slice(0, 200)}` : ''), who(req));
  res.json({ ok: true });
});

app.post('/api/admin/bookings/:id/status', requireAdmin, wrap(async (req, res) => {
  const b = getBooking(req.params.id);
  const status = String(req.body.status || '');
  const allowed = { assigned: ['confirmed', 'assigned'], on_trip: ['assigned'], completed: ['on_trip'], cancelled: ['otp_pending', 'payment_pending', 'payment_review', 'confirmed', 'assigned'] };
  if (!allowed[status]) throw bad('Invalid status');
  if (!allowed[status].includes(b.status)) throw bad(`Cannot change from "${STATUS_LABELS[b.status]}" to "${STATUS_LABELS[status]}"`);
  if (status === 'assigned') {
    const v = db.prepare('SELECT * FROM vehicles WHERE number = ? AND active = 1').get(V.normVehicle(req.body.vehicleNumber));
    if (!v) throw bad('Select an active vehicle');
    const busyTrip = db.prepare("SELECT id FROM bookings WHERE vehicle_id = ? AND status = 'on_trip' AND id <> ?").get(v.id, b.id);
    if (busyTrip && !req.body.force) throw bad(`${v.number} is currently on trip ${busyTrip.id}. Complete that trip first.`);
    const payout = req.body.driverPayout != null && req.body.driverPayout !== '' ? Math.max(0, Math.round(Number(req.body.driverPayout))) : (b.driver_payout || defaultPayout(b, v));
    const payMode = ['online', 'cash', 'company'].includes(req.body.payMode) ? req.body.payMode : (b.pay_mode || defaultPayMode(b));
    db.prepare("UPDATE bookings SET status='assigned', vehicle_id=?, driver_payout=?, pay_mode=? WHERE id=?").run(v.id, payout, payMode, b.id);
    logEvent(b.id, 'assigned', `Cab ${v.number} assigned, driver ${v.driver_name || '-'} (${v.driver_phone || '-'}) · payout ₹${payout}, paid ${payMode}`, who(req));
    maybeSendLive(b.id, who(req), req); // cab assigned inside the 20-minute window → send the live link now
  } else if (status === 'on_trip') {
    db.prepare("UPDATE bookings SET status='on_trip', trip_started_at=? WHERE id=?").run(nowIso(), b.id);
    logEvent(b.id, 'trip_start', 'Passenger picked up – trip started', who(req));
    maybeSendLive(b.id, who(req), req, true); // trip started early → make sure the link went out
  } else if (status === 'completed') {
    const endedAt = nowIso();
    if (b.trip_type === 'rental') {
      // Usage defaults: km from the car's GPS trail during the trip, hours from start → end. The office can correct both.
      const gpsKm = b.vehicle_id && b.trip_started_at ? trackData(b.vehicle_id, Date.parse(b.trip_started_at)).trailKm : 0;
      const usedH = b.trip_started_at ? (Date.parse(endedAt) - Date.parse(b.trip_started_at)) / 3600000 : 0;
      const km = req.body.actualKm != null && req.body.actualKm !== '' ? Number(req.body.actualKm) : gpsKm;
      const hrs = req.body.actualHours != null && req.body.actualHours !== '' ? Number(req.body.actualHours) : usedH;
      if (!(km >= 0 && km < 2000) || !(hrs >= 0 && hrs < 72)) throw bad('Enter valid km driven and hours used');
      const ex = await fareEngine.extras({ rentalPackage: b.rental_package, actualKm: km, actualHours: hrs });
      tx(() => {
        const company = b.billing === 'company';
        const st = ex.total ? (company ? 'billed' : 'due') : 'none';
        const inv = company && ex.total ? nextInvoiceNo() : null;
        db.prepare('UPDATE bookings SET status=\'completed\', trip_ended_at=?, actual_km=?, actual_hours=?, extra_json=?, extra_total=?, extra_status=?, extra_invoice_no=?, extra_invoice_at=? WHERE id=?')
          .run(endedAt, ex.actualKm, ex.actualHours, JSON.stringify(ex), ex.total, st, inv, inv ? endedAt : null, b.id);
        logEvent(b.id, 'trip_end', `Rental completed – ${ex.actualKm} km, ${ex.actualHours} h used${ex.total ? `; extra charges ₹${ex.total}${company ? ` billed to company (invoice ${inv})` : ' due'}` : '; no extra charges'}`, who(req));
      });
    } else {
      // Record the actual distance (car GPS between start and end) and duration, shown on the invoice like a ride receipt
      const start = b.trip_started_at ? Date.parse(b.trip_started_at) : null;
      const gpsKm = b.vehicle_id && start ? trackData(b.vehicle_id, start).trailKm : null;
      const hrs = start ? Math.round(((Date.parse(endedAt) - start) / 3600000) * 100) / 100 : null;
      db.prepare("UPDATE bookings SET status='completed', trip_ended_at=?, actual_km=?, actual_hours=? WHERE id=?").run(endedAt, gpsKm || null, hrs, b.id);
      logEvent(b.id, 'trip_end', `Trip completed – passenger dropped${gpsKm ? ` (${gpsKm} km by GPS` : ''}${hrs != null ? `${gpsKm ? ', ' : ' ('}${Math.round(hrs * 60)} min)` : gpsKm ? ')' : ''}`, who(req));
    }
    sendRideReceipt(b.id, req).catch((e) => console.error('Ride receipt email failed', e.message));
  } else {
    db.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").run(b.id);
    logEvent(b.id, 'cancelled', 'Cancelled by office' + (req.body.reason ? `: ${String(req.body.reason).slice(0, 200)}` : ''), who(req));
  }
  res.json(serialize(getBooking(b.id), { admin: true }));
}));

// Rental extra charges received (UPI / cash to driver) → supplementary tax invoice
app.post('/api/admin/bookings/:id/extra-paid', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  if (b.extra_status !== 'due') throw bad('No extra charges are due for this booking');
  const method = String(req.body.method || 'UPI').slice(0, 20), ref = req.body.ref ? String(req.body.ref).toUpperCase().slice(0, 30) : null;
  const inv = tx(() => {
    const n = nextInvoiceNo();
    db.prepare("UPDATE bookings SET extra_status='paid', extra_invoice_no=?, extra_invoice_at=? WHERE id=?").run(n, nowIso(), b.id);
    logEvent(b.id, 'extra_paid', `Extra charges ₹${b.extra_total} received (${method}${ref ? ', ref ' + ref : ''}) – supplementary invoice ${n}`, who(req));
    return n;
  });
  res.json({ ok: true, invoiceNo: inv });
});

app.post('/api/admin/bookings/:id/verify-id', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  db.prepare('UPDATE bookings SET id_verified = ? WHERE id = ?').run(req.body.verified ? 1 : 0, b.id);
  logEvent(b.id, 'id', req.body.verified ? `${V.ID_TYPES[b.id_type].label} verified` : 'ID verification removed', who(req));
  res.json({ ok: true });
});

app.get('/api/admin/bookings/:id/id-doc', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  if (!b.id_doc) throw new HttpError(404, 'No document uploaded');
  const file = path.join(dataDir, 'uploads', path.basename(b.id_doc));
  if (!fs.existsSync(file)) throw new HttpError(404, 'Document file is missing on the server');
  audit(req, 'id_doc_viewed', b.id);
  res.set('Cache-Control', 'no-store');
  if (!file.endsWith('.enc')) return res.sendFile(file); // uploaded before encryption was added
  const ext = path.basename(file, '.enc').split('.').pop();
  res.type({ png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' }[ext] || 'application/octet-stream');
  res.send(sec.decryptBuf(fs.readFileSync(file)));
});

// Profit ledger: per completed trip, fare → taxable + GST (passed through) − driver payout − gateway fee = margin (before fuel/maintenance).
// Period is in IST; revenue is dated by trip end (falling back to pickup time).
function periodRange(period) {
  const istNow = new Date(Date.now() + 330 * 60000);
  const y = istNow.getUTCFullYear(), m = istNow.getUTCMonth(), d = istNow.getUTCDate();
  const istMidnight = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd) - 330 * 60000); // IST 00:00 as a UTC instant
  if (period === 'today') return { from: istMidnight(y, m, d), to: istMidnight(y, m, d + 1), label: 'Today' };
  if (period === 'lastmonth') return { from: istMidnight(y, m - 1, 1), to: istMidnight(y, m, 1), label: 'Last month' };
  if (period === 'all') return { from: new Date(0), to: new Date(Date.now() + 2 * 86400000), label: 'All time' };
  return { from: istMidnight(y, m, 1), to: istMidnight(y, m + 1, 1), label: 'This month' };
}
app.get('/api/admin/ledger', requireAdmin, (req, res) => {
  const { from, to, label } = periodRange(String(req.query.period || 'month'));
  const feePct = cfg.business.gatewayFeePct;
  const rows = db.prepare("SELECT id, pickup_name, drop_name, pickup_at, trip_ended_at, total, fare_json, driver_payout, pay_mode, payment_method FROM bookings WHERE status='completed' ORDER BY COALESCE(trip_ended_at, pickup_at) DESC").all();
  const totals = { trips: 0, gross: 0, taxable: 0, gst: 0, payout: 0, fee: 0, margin: 0 };
  const trips = [];
  for (const b of rows) {
    const when = Date.parse(b.trip_ended_at || b.pickup_at);
    if (!(when >= from.getTime() && when < to.getTime())) continue;
    const fare = J(b.fare_json, {});
    const gst = Math.round(fare.gst != null ? fare.gst : b.total - b.total / (1 + (fare.gstPct || 5) / 100));
    const taxable = b.total - gst;
    const fee = /razorpay/i.test(b.payment_method || '') ? Math.round((b.total * feePct) / 100) : 0;
    const margin = taxable - b.driver_payout - fee;
    totals.trips++; totals.gross += b.total; totals.taxable += taxable; totals.gst += gst; totals.payout += b.driver_payout; totals.fee += fee; totals.margin += margin;
    trips.push({ id: b.id, route: `${b.pickup_name} → ${b.drop_name}`, at: b.trip_ended_at || b.pickup_at, total: b.total, taxable, gst, payout: b.driver_payout, payMode: b.pay_mode || 'online', fee, margin });
  }
  res.json({ period: { label, from: from.toISOString(), to: to.toISOString() }, totals, feePct, trips });
});

// Driver settlement: per driver/cab, completed trips grouped into pending vs already settled, with the money owed each way.
app.get('/api/admin/settlements', requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT id, pickup_name, drop_name, pickup_at, trip_ended_at, total, driver_payout, pay_mode, driver_settled_at, vehicle_id FROM bookings WHERE vehicle_id IS NOT NULL AND status='completed' ORDER BY trip_ended_at DESC").all();
  const vehicles = Object.fromEntries(db.prepare('SELECT id, number, model, driver_name, driver_phone, payout_pct FROM vehicles').all().map((v) => [v.id, v]));
  const agg = () => ({ trips: 0, gross: 0, payout: 0, cash: 0, net: 0 });
  const groups = {};
  for (const b of rows) {
    const v = vehicles[b.vehicle_id]; if (!v) continue;
    const g = groups[v.number] || (groups[v.number] = {
      vehicle: { number: v.number, model: v.model, driverName: v.driver_name, driverPhone: v.driver_phone, payoutPct: v.payout_pct != null ? v.payout_pct : cfg.business.driverPayoutPct },
      pending: agg(), settled: agg(), trips: [],
    });
    const payMode = b.pay_mode || 'online';
    const net = tripBalance(b.total, b.driver_payout, payMode);
    const bucket = b.driver_settled_at ? g.settled : g.pending;
    bucket.trips++; bucket.gross += b.total; bucket.payout += b.driver_payout; bucket.cash += payMode === 'cash' ? b.total : 0; bucket.net += net;
    g.trips.push({ id: b.id, route: `${b.pickup_name} → ${b.drop_name}`, pickupAt: b.pickup_at, endedAt: b.trip_ended_at, total: b.total, payout: b.driver_payout, payMode, net, settledAt: b.driver_settled_at || null });
  }
  const drivers = Object.values(groups).sort((a, b) => b.pending.net - a.pending.net);
  const totals = drivers.reduce((t, d) => { t.pendingNet += d.pending.net; t.pendingTrips += d.pending.trips; return t; }, { pendingNet: 0, pendingTrips: 0 });
  res.json({ drivers, totals, payoutPct: cfg.business.driverPayoutPct });
});

// Adjust one trip's driver payout / pay mode before it is settled (owner correction).
app.post('/api/admin/bookings/:id/settlement', requireAdmin, (req, res) => {
  const b = getBooking(req.params.id);
  if (!b.vehicle_id) throw bad('Assign a cab to this booking first');
  if (b.driver_settled_at) throw bad('This trip is already settled with the driver');
  const payout = req.body.driverPayout != null && req.body.driverPayout !== '' ? Math.max(0, Math.round(Number(req.body.driverPayout))) : b.driver_payout;
  if (!(payout >= 0 && payout <= b.total + 100000)) throw bad('Enter a valid payout amount');
  const payMode = ['online', 'cash', 'company'].includes(req.body.payMode) ? req.body.payMode : (b.pay_mode || 'online');
  db.prepare('UPDATE bookings SET driver_payout=?, pay_mode=? WHERE id=?').run(payout, payMode, b.id);
  logEvent(b.id, 'settlement', `Driver payout set to ₹${payout}, paid ${payMode}`, who(req));
  res.json(serialize(getBooking(b.id), { admin: true }));
});

// Mark all of a cab's currently-pending completed trips as settled with the driver.
app.post('/api/admin/settlements/:number/settle', requireOwner, (req, res) => {
  const v = db.prepare('SELECT * FROM vehicles WHERE number = ?').get(V.normVehicle(req.params.number));
  if (!v) throw bad('Unknown vehicle');
  const now = nowIso();
  const r = db.prepare("UPDATE bookings SET driver_settled_at=? WHERE vehicle_id=? AND status='completed' AND driver_settled_at IS NULL").run(now, v.id);
  if (!r.changes) throw bad('Nothing pending to settle for this cab');
  audit(req, 'driver_settle', `Settled ${r.changes} trip(s) with driver ${v.driver_name || '-'} (${v.number})`);
  res.json({ ok: true, settled: r.changes, at: now });
});

app.get('/api/admin/vehicles', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM vehicles ORDER BY active DESC, number').all();
  res.json(rows.map((v) => {
    const last = db.prepare('SELECT lat, lng, speed, ts FROM gps_pings WHERE vehicle_id = ? ORDER BY ts DESC LIMIT 1').get(v.id);
    const cur = db.prepare("SELECT id, status FROM bookings WHERE vehicle_id = ? AND status IN ('assigned','on_trip') ORDER BY pickup_at LIMIT 1").get(v.id);
    return { ...v, last, live: !!(last && Date.now() - last.ts < 3 * 60000), currentBooking: cur || null };
  }));
});

app.post('/api/admin/vehicles', requireOwner, (req, res) => {
  const b = req.body || {};
  const number = V.normVehicle(b.number);
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(number) && !/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(number)) throw bad('Enter a valid vehicle registration number, e.g. DL1CAB1234');
  if (b.driverPhone && !V.validPhone(b.driverPhone)) throw bad('Invalid driver mobile number');
  const ex = db.prepare('SELECT id, gps_device_id FROM vehicles WHERE number = ?').get(number);
  const deviceId = String(b.gpsDeviceId || '').trim() || null;
  // The device ID is what authorises GPS position updates on /gps/osmand, so it must be hard to guess
  // (a 15-digit IMEI or a generated ID). An unchanged existing ID is kept as is.
  if (deviceId && deviceId !== ex?.gps_device_id && !/^[A-Za-z0-9_-]{12,64}$/.test(deviceId)) throw bad('GPS device ID must be 12–64 letters/digits (use the tracker IMEI or click Generate)');
  const payoutPct = b.payoutPct === '' || b.payoutPct == null ? null : Math.min(100, Math.max(0, Math.round(Number(b.payoutPct))));
  if (payoutPct != null && !Number.isFinite(payoutPct)) throw bad('Driver payout % must be between 0 and 100');
  const vals = [b.model || 'Maruti Suzuki Dzire', b.color || null, b.fuel || null, parseInt(b.year, 10) || null, deviceId, b.driverName || null, b.driverPhone ? V.normPhone(b.driverPhone) : null, b.active === false ? 0 : 1, payoutPct];
  try {
    if (ex) db.prepare('UPDATE vehicles SET model=?, color=?, fuel=?, year=?, gps_device_id=?, driver_name=?, driver_phone=?, active=?, payout_pct=? WHERE id=?').run(...vals, ex.id);
    else db.prepare('INSERT INTO vehicles (model, color, fuel, year, gps_device_id, driver_name, driver_phone, active, payout_pct, number) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...vals, number);
  } catch (e) {
    if (/UNIQUE/.test(e.message)) throw bad('GPS device ID is already linked to another vehicle');
    throw e;
  }
  audit(req, ex ? 'vehicle_updated' : 'vehicle_added', `${number}${deviceId !== (ex?.gps_device_id ?? null) ? ' (GPS device ID changed)' : ''}`);
  res.json({ ok: true, number });
});

// Track any car by registration number (owner/admin only – exposes live location)
app.get('/api/admin/track/:number', requireAdmin, (req, res) => {
  const v = db.prepare('SELECT * FROM vehicles WHERE number = ?').get(V.normVehicle(req.params.number));
  if (!v) throw new HttpError(404, 'No vehicle registered with this number');
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 6));
  const from = req.query.date ? Date.parse(req.query.date + 'T00:00:00') : Date.now() - hours * 3600000;
  const to = req.query.date ? from + 864e5 : Infinity;
  const t = trackData(v.id, from);
  if (to !== Infinity) t.trail = t.trail.filter((p) => p[2] < to);
  const cur = db.prepare("SELECT * FROM bookings WHERE vehicle_id = ? AND status IN ('assigned','on_trip') ORDER BY pickup_at LIMIT 1").get(v.id);
  res.json({ vehicle: { number: v.number, model: v.model, color: v.color, driverName: v.driver_name, driverPhone: v.driver_phone, gpsDeviceId: v.gps_device_id }, ...t,
    booking: cur ? { id: cur.id, status: cur.status, pickup: { name: cur.pickup_name, lat: cur.pickup_lat, lng: cur.pickup_lng }, drop: { name: cur.drop_name, lat: cur.drop_lat, lng: cur.drop_lng }, route: J(cur.route_json, {}).geometry || [] } : null });
});

// ---------- static PWA ----------
// Fleet partners ("Attach your car") and drivers ("Drive with us"): applications, strict rules, review stages
require('./analytics').register(app, { db, rateLimit, requireOwner });
require('./ai').register(app, { db, cfg, geo, parseTrip, quote, getBooking, hydrate, rateLimit, requireAdmin, audit, bad, wrap, STATUS_LABELS });
// Create a booking from the WhatsApp flow. The WhatsApp number is already a verified phone, so no OTP: the booking
// starts at payment_pending and the customer pays via the link. ID is collected at pickup (placeholder here).
function createWaBooking({ name, phone, email, trip, fare, route, pax }) {
  const date = new Date();
  const id = `ST${String(date.getFullYear()).slice(2)}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}${sec.token(3).toUpperCase()}`;
  const accessToken = sec.token();
  const ph = V.normPhone(phone);
  const cust = db.prepare('SELECT id FROM customers WHERE phone_hash = ?').get(phoneHash(ph));
  const passengers = Array.from({ length: pax }, (_, i) => ({ title: '', name: i === 0 ? String(name).slice(0, 80) : '', age: i === 0 ? 30 : null, gender: '', type: 'adult' }));
  db.prepare(`INSERT INTO bookings (id, access_token, status, source, pickup_name, pickup_lat, pickup_lng, drop_name, drop_lat, drop_lng, airport,
    pickup_at, trip_type, days, car_type, distance_km, duration_min, route_source, route_json, fare_json, total,
    customer_name, phone, email, id_type, id_number_enc, id_masked, id_format_valid, id_doc, passengers_json, luggage_json, notes,
    customer_id, phone_hash, email_hash, rental_package, company_id, billing, otp_verified_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, accessToken, 'payment_pending', 'whatsapp',
    trip.from.name, trip.from.lat, trip.from.lng, trip.to.name, trip.to.lat, trip.to.lng, trip.from.airport || trip.to.airport ? 1 : 0,
    trip.pickupAt.toISOString(), trip.tripType, trip.days, 'dzire', fare.distanceKm, fare.durationMin, route.source,
    JSON.stringify({ geometry: route.geometry, steps: route.steps, stops: trip.stops || [] }), JSON.stringify(fare), fare.total,
    encPII(String(name).slice(0, 80)), encPII(ph), encPII(String(email || '')), '', sec.encrypt('—'), '—',
    0, null, encPII(JSON.stringify(passengers)), JSON.stringify(trip.luggage), encPII('Booked via WhatsApp'),
    cust ? cust.id : null, phoneHash(ph), emailHash(String(email || '')), trip.rentalPackage, null, 'personal', nowIso());
  logEvent(id, 'created', `Booking created via WhatsApp (${pax} passenger${pax > 1 ? 's' : ''})`, 'whatsapp');
  return { id, total: fare.total };
}

require('./partners').register(app, { db, cfg, sec, V, issueOtp, checkOtp, sendToPhone, sendEmail, rateLimit, requireAdmin, audit, bad, HttpError, wrap, encPII, decPII, phoneHash, dataDir, geo });
require('./wabooking').register(app, { cfg, db, geo, parseTrip, quote, createWaBooking, sendWhatsAppText, notifyOwner, baseUrl, nowIso, phoneHash, statusLabels: STATUS_LABELS });
require('./razorpay').register(app, { cfg, authBooking, getBooking, confirmPayment, logEvent, bad, HttpError, wrap, rateLimit });

// Production serves the minified bundle (public/dist/app.min.js, built with `npm run build`) and never the readable
// source modules in public/js, so the app's code is not handed out as-is.
const DIST = path.join(__dirname, '..', 'public', 'dist', 'app.min.js');
if ((process.env.NODE_ENV === 'production' || process.env.SERVE_BUNDLE === '1') && fs.existsSync(DIST)) {
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8')
    .replace('src="/js/app.js"', `src="/dist/app.min.js?v=${fs.statSync(DIST).mtimeMs.toString(36)}"`);
  app.get(['/', '/index.html'], (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(indexHtml));
  app.use('/js', (req, res) => res.status(404).type('text/plain').send('Not found'));
}

// SEO landing pages (/delhi-to-agra-taxi …), sitemap.xml, robots.txt
const seoSlugs = require('./seo').register(app, cfg);

app.use(express.static(path.join(__dirname, '..', 'public'), {
  // HTML / service worker / manifest: always revalidate. Photos: cached 7 days. JS/CSS: revalidate (cheap 304s via ETag).
  setHeaders: (res, file) => {
    if (/sw\.js$|\.webmanifest$|index\.html$|credits\.json$/.test(file)) res.set('Cache-Control', 'no-cache');
    else if (/\.(webp|png|jpe?g|svg|ico)$/.test(file)) res.set('Cache-Control', 'public, max-age=604800');
    else res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  },
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.type === 'entity.too.large' ? 413 : err instanceof SyntaxError ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : err.message, ...(status !== 500 && err.extra) });
});

if (require.main === module) {
  if (!cfg.devMode && (cfg.adminPassword === 'admin123' || cfg.secretKey.startsWith('change-this'))) {
    console.error('Refusing to start in production with the default ADMIN_PASSWORD or SECRET_KEY.');
    process.exit(1);
  }
  // Every minute: send live tracking links for rides whose pickup is within the next 20 minutes
  setInterval(() => { try { dispatchLiveLinks(); } catch (e) { console.error('Live link dispatcher', e.message); } }, 60000).unref();
  setTimeout(() => { try { dispatchLiveLinks(); } catch (e) { console.error(e.message); } }, 5000).unref();
  if (process.env.USE_CORE === '1') require('./corebridge').ready().then((up) => console.log(up ? '[core] compiled C# business engine active (ShubhTravel.Core.dll)' : '[core] C# engine unavailable – using the JavaScript engine'));
  app.listen(cfg.port, process.env.HOST || '0.0.0.0', () => {
    console.log(`Shubh-Travel running on port ${cfg.port}`);
    if (cfg.adminPassword === 'admin123') console.warn('WARNING: default admin password in use – set ADMIN_PASSWORD in .env');
  });
}
module.exports = app;
