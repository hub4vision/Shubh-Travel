// Usage: node acct-test.js <baseUrl> <dataDir>
const path = require('path'), fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const [B, dataDir] = process.argv.slice(2);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const trip = { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 },
  pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mrs', name: 'Asha Verma', age: 41, gender: 'F' }], luggage: { large: 1 } };
const PHONE = '9123456780', EMAIL = 'asha.verma@example.com';

(async () => {
  // ---- owner password stored hashed ----
  let r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } });
  ok(r.s === 200, 'owner logs in with ADMIN_PASSWORD (seeds the hash)');
  let owner = r.d.token;
  const db = new DatabaseSync(path.join(dataDir, 'shubh-travel.db'), { readOnly: true });
  const pwHash = db.prepare("SELECT value FROM settings WHERE key = 'owner_pw_hash'").get()?.value || '';
  ok(pwHash.startsWith('scrypt$') && !pwHash.includes('admin123'), 'owner password stored only as scrypt hash');
  r = await j('/api/admin/password', { method: 'POST', t: owner, body: { current: 'admin123', next: 'short' } }); ok(r.s === 400, 'owner new password must be 12+ chars');
  r = await j('/api/admin/password', { method: 'POST', t: owner, body: { current: 'admin123', next: 'Owner-New-Pass-2026' } }); ok(r.s === 200, 'owner changes password in dashboard');
  r = await j('/api/admin/stats', { t: owner }); ok(r.s === 401, 'old owner session revoked after password change');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } }); ok(r.s === 401, 'old env password no longer accepted');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'Owner-New-Pass-2026' } }); ok(r.s === 200, 'owner logs in with new password'); owner = r.d.token;

  // ---- customer registration ----
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Asha Verma', phone: PHONE, email: EMAIL, password: 'short' } }); ok(r.s === 400, 'weak password rejected');
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Asha Verma', phone: PHONE, email: EMAIL, password: 'onlyletters' } }); ok(r.s === 400, 'password without a number rejected');
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Asha Verma', phone: PHONE, email: EMAIL, password: 'travel2026' } });
  ok(r.s === 201 && r.d.otp?.devOtp, 'register sends OTP');
  const cid = r.d.customerId, code = r.d.otp?.devOtp;
  r = await j('/api/auth/login', { method: 'POST', body: { login: PHONE, password: 'travel2026' } }); ok(r.s === 403 && r.d.needVerify, 'unverified account must verify OTP before login');
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: cid, code: '000000' } }); ok(r.s === 400, 'wrong account OTP rejected');
  // login above re-issued an OTP (old one invalidated) — use the latest
  const code2 = (await j('/api/auth/login', { method: 'POST', body: { login: PHONE, password: 'travel2026' } })).d?.otp?.devOtp;
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: cid, code: code2 || code } });
  ok(r.s === 200 && r.d.token && r.d.user.phone === PHONE, 'OTP verifies account and logs in');
  let asha = r.d.token;
  r = await j('/api/auth/register', { method: 'POST', body: { name: 'Someone', phone: PHONE, email: 'x@example.com', password: 'travel2026' } }); ok(r.s === 409, 'duplicate mobile cannot register');
  r = await j('/api/auth/login', { method: 'POST', body: { login: EMAIL.toUpperCase(), password: 'wrong123' } }); ok(r.s === 401, 'wrong password rejected');
  r = await j('/api/auth/login', { method: 'POST', body: { login: EMAIL.toUpperCase(), password: 'travel2026' } }); ok(r.s === 200, 'login with email (case-insensitive)');
  r = await j('/api/auth/login', { method: 'POST', body: { login: '+91 ' + PHONE, password: 'travel2026' } }); ok(r.s === 200, 'login with mobile'); asha = r.d.token;

  // ---- booking requires login ----
  const body = { ...trip, customer: { name: 'Asha Verma', phone: '9000000001', email: 'spoof@example.com', idType: 'pan', idNumber: 'ABCPE1234F' } };
  r = await j('/api/bookings', { method: 'POST', body }); ok(r.s === 401, 'booking without login rejected');
  r = await j('/api/bookings', { method: 'POST', c: asha, body }); ok(r.s === 201 && !('token' in r.d), 'logged-in customer books (no booking link token)');
  const bid = r.d.id;
  r = await j(`/api/bookings/${bid}`); ok(r.s === 401, 'booking hidden without login');
  r = await j(`/api/bookings/${bid}`, { c: asha }); ok(r.s === 200 && r.d.customer.phone.endsWith('6780'), 'booking uses account mobile, not the one typed');
  r = await j(`/api/bookings/${bid}/payment`, { c: asha }); ok(r.s === 200 && r.d.amount > 0, 'logged-in customer goes straight to payment (account mobile already OTP-verified)');

  // second customer cannot see it
  let o = await j('/api/auth/register', { method: 'POST', body: { name: 'Ravi Kumar', phone: '9988776655', email: 'ravi@example.com', password: 'ravi2026x' } });
  o = await j('/api/auth/verify', { method: 'POST', body: { customerId: o.d.customerId, code: o.d.otp?.devOtp } });
  const ravi = o.d.token;
  r = await j(`/api/bookings/${bid}`, { c: ravi }); ok(r.s === 403, 'other customer cannot open the booking');
  r = await j(`/api/bookings/${bid}/invoice`, { c: ravi }); ok(r.s === 403, 'other customer cannot open the invoice');
  r = await j('/api/me/bookings', { c: ravi }); ok(r.s === 200 && r.d.length === 0, "other customer's list is empty");
  r = await j('/api/me/bookings', { c: asha }); ok(r.d.length === 1 && r.d[0].id === bid, 'My bookings lists own booking');
  r = await j(`/api/bookings/${bid}`, { t: owner }); ok(r.s === 200 && r.d.customer.name === 'Asha Verma', 'office can open any booking');
  r = await j('/api/admin/bookings?q=asha', { t: owner }); ok(r.d.some((b) => b.id === bid), 'office search by name works on encrypted data');
  r = await j('/api/admin/bookings?q=6780', { t: owner }); ok(r.d.some((b) => b.id === bid), 'office search by mobile works on encrypted data');

  // phone booking by office shows up for the customer with that verified mobile
  r = await j('/api/bookings', { method: 'POST', t: owner, body: { ...trip, source: 'phone', customer: { name: 'Ravi Kumar', phone: '9988776655', email: 'ravi@example.com', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  ok(r.s === 201, 'office creates phone booking');
  const pid = r.d.id;
  r = await j('/api/me/bookings', { c: ravi }); ok(r.d.some((b) => b.id === pid), 'phone booking appears in that customer\'s account');
  r = await j(`/api/bookings/${pid}`, { c: asha }); ok(r.s === 403, 'but not in anyone else\'s');

  // ---- data at rest ----
  const row = db.prepare('SELECT customer_name, phone, email, passengers_json, phone_hash FROM bookings WHERE id = ?').get(bid);
  ok(['customer_name', 'phone', 'email', 'passengers_json'].every((k) => row[k].startsWith('enc1:')) && row.phone_hash.length === 64, 'booking personal fields encrypted, mobile stored as hash');
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(cid);
  ok(cust.name_enc.startsWith('enc1:') && cust.phone_enc.startsWith('enc1:') && cust.email_enc.startsWith('enc1:') && cust.password_hash.startsWith('scrypt$'), 'customer record encrypted, password hashed');
  db.close();
  const raw = ['shubh-travel.db', 'shubh-travel.db-wal'].map((f) => { try { return fs.readFileSync(path.join(dataDir, f)); } catch { return Buffer.alloc(0); } });
  ok(raw.every((b) => !b.includes(PHONE) && !b.includes(EMAIL) && !b.includes('Asha Verma') && !b.includes('travel2026')), 'mobile, email, name and password not found anywhere in the database files');

  // ---- forgot / reset password ----
  r = await j('/api/auth/forgot', { method: 'POST', body: { login: 'nobody@example.com' } }); const generic = r.d.message;
  r = await j('/api/auth/forgot', { method: 'POST', body: { login: EMAIL } });
  ok(r.s === 200 && r.d.message === generic && r.d.otp?.devOtp, 'forgot password: same reply for unknown accounts, OTP for real one');
  const rc = r.d.otp?.devOtp;
  r = await j('/api/auth/reset', { method: 'POST', body: { login: EMAIL, code: '111111', password: 'newpass2026' } }); ok(r.s === 400, 'reset with wrong OTP rejected');
  r = await j('/api/auth/reset', { method: 'POST', body: { login: EMAIL, code: rc, password: 'newpass2026' } }); ok(r.s === 200 && r.d.token, 'reset with OTP sets new password');
  const asha2 = r.d.token;
  r = await j('/api/me/bookings', { c: asha }); ok(r.s === 401, 'old sessions revoked after reset');
  r = await j('/api/auth/login', { method: 'POST', body: { login: PHONE, password: 'travel2026' } }); ok(r.s === 401, 'old password no longer works');
  r = await j('/api/auth/password', { method: 'POST', c: asha2, body: { current: 'newpass2026', next: 'another2027' } }); ok(r.s === 200 && r.d.token, 'customer changes password from account');
  r = await j('/api/auth/me', { c: r.d.token }); ok(r.s === 200 && r.d.email === EMAIL, 'new session works, profile decrypted');
  r = await j('/api/bookings/lookup', { method: 'POST', body: { id: bid, phone: PHONE } }); ok(r.s === 404, 'old ID + mobile lookup endpoint removed');

  // ---- features / branding ----
  r = await j('/api/config'); ok(r.d.business.name === 'Shubh-Travel' && r.d.car.features.some((f) => /Dashcam/.test(f)) && r.d.car.features.some((f) => /music system/i.test(f)), 'brand Shubh-Travel, dashcam + music system listed');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
