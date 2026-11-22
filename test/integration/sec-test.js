// Usage: node sec-test.js <projectDir> <baseUrl> <dataDir>
const path = require('path'), fs = require('fs');
const [proj, B, dataDir] = process.argv.slice(2);
const sec = require(path.join(proj, 'server/security.js'));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const j = async (p, o = {}) => {
  const r = await fetch(B + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}), ...(o.h || {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const d = await r.json().catch(() => null); return { s: r.status, d, h: r.headers };
};
(async () => {
  const home = await fetch(B + '/');
  const csp = home.headers.get('content-security-policy') || '';
  ok(csp.includes("script-src 'self' https://unpkg.com") && csp.includes("object-src 'none'"), 'CSP header on pages');
  ok(home.headers.get('permissions-policy')?.includes('camera=()'), 'Permissions-Policy header');

  let r = await j('/api/admin/login', { method: 'POST', body: { password: 'admin123' } });
  ok(r.s === 200 && r.d.token.split('.').length === 3 && r.d.user.role === 'owner', 'owner login (default username)');
  const owner = r.d.token;
  r = await j('/api/admin/stats', { t: owner.split('.')[0] + '.' + owner.split('.')[2] }); ok(r.s === 401, 'old-format token rejected');
  r = await j('/api/admin/stats', { t: owner.replace('.owner.', '.1.') }); ok(r.s === 401, 'token with swapped account rejected');

  // owner 2FA
  r = await j('/api/admin/2fa/setup', { method: 'POST', t: owner, body: {} });
  ok(r.s === 200 && r.d.qr.startsWith('data:image/png') && r.d.secret.length === 32, '2FA setup returns QR + secret');
  const secret = r.d.secret;
  r = await j('/api/admin/2fa/enable', { method: 'POST', t: owner, body: { code: '000000' } }); ok(r.s === 400, '2FA enable rejects wrong code');
  const step = Math.floor(Date.now() / 30000);
  r = await j('/api/admin/2fa/enable', { method: 'POST', t: owner, body: { code: sec.totpAt(secret, step) } }); ok(r.s === 200, '2FA enable with correct code');
  r = await j('/api/admin/stats', { t: owner }); ok(r.s === 200, 'existing session still valid after enabling 2FA');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } }); ok(r.s === 401 && r.d.need2fa, 'login now asks for 2FA code');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123', code: sec.totpAt(secret, step) } }); ok(r.s === 401, 'reused 2FA code (same step) rejected');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123', code: sec.totpAt(secret, step + 1) } }); ok(r.s === 200, 'login with fresh 2FA code');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'nope', code: sec.totpAt(secret, step + 1) } }); ok(r.s === 401 && !r.d.need2fa, 'wrong password rejected before 2FA');

  // staff
  r = await j('/api/admin/staff', { method: 'POST', t: owner, body: { username: 'ravi', name: 'Ravi', password: 'short' } }); ok(r.s === 400, 'short staff password rejected');
  r = await j('/api/admin/staff', { method: 'POST', t: owner, body: { username: 'ravi', name: 'Ravi Kumar', password: 'ravi-pass-123' } }); ok(r.s === 200, 'owner adds staff');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'Ravi', password: 'ravi-pass-123' } }); ok(r.s === 200 && r.d.user.role === 'staff', 'staff login (case-insensitive username)');
  const staff = r.d.token;
  r = await j('/api/admin/bookings', { t: staff }); ok(r.s === 200, 'staff can list bookings');
  r = await j('/api/admin/staff', { t: staff }); ok(r.s === 403, 'staff cannot manage staff');
  r = await j('/api/admin/audit', { t: staff }); ok(r.s === 403, 'staff cannot read activity log');
  r = await j('/api/admin/vehicles', { method: 'POST', t: staff, body: { number: 'DL1CAB9999' } }); ok(r.s === 403, 'staff cannot add vehicles');
  r = await j('/api/admin/password', { method: 'POST', t: staff, body: { current: 'ravi-pass-123', next: 'ravi-new-pass-456' } }); ok(r.s === 200, 'staff changes own password');
  r = await j('/api/admin/bookings', { t: staff }); ok(r.s === 401, 'old staff session revoked after password change');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'ravi', password: 'ravi-new-pass-456' } }); const staff2 = r.d.token; ok(r.s === 200, 'staff login with new password');
  r = await j('/api/admin/staff', { method: 'POST', t: owner, body: { username: 'ravi', active: false } }); ok(r.s === 200, 'owner disables staff');
  r = await j('/api/admin/bookings', { t: staff2 }); ok(r.s === 401, 'disabled staff session rejected');
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'ravi', password: 'ravi-new-pass-456' } }); ok(r.s === 401, 'disabled staff cannot log in');
  await j('/api/admin/staff', { method: 'POST', t: owner, body: { username: 'ravi', active: true } });

  // GPS device IDs
  r = await j('/api/admin/vehicles', { method: 'POST', t: owner, body: { number: 'DL1CAB5555', gpsDeviceId: 'car5' } }); ok(r.s === 400, 'short GPS device ID rejected');
  r = await j('/api/admin/vehicles', { method: 'POST', t: owner, body: { number: 'DL1CAB5555', gpsDeviceId: 'dz-0123456789abcdef' } }); ok(r.s === 200, 'long GPS device ID accepted');
  r = await j('/api/admin/vehicles', { method: 'POST', t: owner, body: { number: 'DL1CAB1234', gpsDeviceId: 'dzire01', driverName: 'Demo Driver 2' } }); ok(r.s === 200, 'unchanged existing device ID still saves');
  const os = await fetch(`${B}/gps/osmand?id=dz-0123456789abcdef&lat=28.6&lon=77.2&timestamp=${Math.floor(Date.now() / 1000)}`); ok(os.status === 200, 'OsmAnd ping with long ID works');

  // booking with encrypted ID upload
  const pdf = Buffer.from('%PDF-1.4\n% test ID document\n%%EOF');
  const body = { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(),
    passengers: [{ title: 'Mr', name: 'Test User', age: 30, gender: 'M' }], luggage: {}, customer: { name: 'Test User', phone: '9876543210', email: 't@example.com', idType: 'pan', idNumber: 'ABCPE1234F' }, idDoc: 'data:application/pdf;base64,' + pdf.toString('base64') };
  let reg = await j('/api/auth/register', { method: 'POST', body: { name: 'Test User', phone: '9811122233', email: 'sec@example.com', password: 'secret123' } });
  reg = await j('/api/auth/verify', { method: 'POST', body: { customerId: reg.d.customerId, code: reg.d.otp?.devOtp } });
  const CT = { 'X-Customer-Token': reg.d.token };
  r = await j('/api/bookings', { method: 'POST', h: CT, body: { ...body, idDoc: 'data:image/png;base64,' + pdf.toString('base64') } }); ok(r.s === 400, 'upload with wrong file signature rejected');
  r = await j('/api/bookings', { method: 'POST', h: CT, body }); ok(r.s === 201, 'booking with PDF upload created');
  const id = r.d.id;
  const files = fs.readdirSync(path.join(dataDir, 'uploads')).filter((f) => f.startsWith(id));
  ok(files.length === 1 && files[0].endsWith('.pdf.enc'), 'upload stored as .enc');
  ok(!fs.readFileSync(path.join(dataDir, 'uploads', files[0])).includes('%PDF'), 'stored file is not readable plaintext');
  const doc = await fetch(`${B}/api/admin/bookings/${id}/id-doc`, { headers: { Authorization: 'Bearer ' + owner } });
  ok(doc.status === 200 && doc.headers.get('content-type').includes('application/pdf') && Buffer.from(await doc.arrayBuffer()).equals(pdf), 'owner gets decrypted original document');
  const doc2 = await fetch(`${B}/api/admin/bookings/${id}/id-doc`, { headers: CT }); ok(doc2.status === 401, 'customer cannot open ID doc');

  // actor on events + audit log
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', h: CT, body: { code: r.d.otp?.devOtp } });
  r = await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: {} }); ok(r.s === 200, 'owner confirms payment');
  r = await j(`/api/bookings/${id}`, { t: owner }); const ev = r.d.events.find((e) => e.type === 'payment');
  ok(ev?.actor === 'owner' && ev.message.includes('verified by owner'), 'booking event records who confirmed');
  r = await j(`/api/bookings/${id}`, { h: CT }); ok(r.d.events.every((e) => !('actor' in e)), 'customer view hides staff names');
  r = await j('/api/admin/audit', { t: owner });
  const acts = r.d.map((a) => a.action);
  ok(['login', 'login_failed', '2fa_enabled', 'staff_added', 'staff_updated', 'password_changed', 'vehicle_added', 'id_doc_viewed'].every((a) => acts.includes(a)), 'activity log has logins, failures, staff, vehicle and ID-doc events');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
