// Rental packages + B2B company accounts. Usage: node b2b-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 300))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const signup = async (name, phone, email) => {
  let r = await j('/api/auth/register', { method: 'POST', body: { name, phone, email, password: 'test2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  return r.d.token;
};
const at = (h) => new Date(Date.now() + h * 3600e3).toISOString();
const tomorrow10 = () => { const d = new Date(Date.now() + 330 * 60000 + 864e5).toISOString().slice(0, 10); return `${d}T10:00:00+05:30`; };
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };
const NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };
const pax = [{ title: 'Mr', name: 'Test Person', age: 30, gender: 'M' }];
const id = { idType: 'pan', idNumber: 'ABCPE1234F' };
const book = async (c, extra) => {
  const r = await j('/api/bookings', { method: 'POST', c, body: { from: CP, pickupAt: tomorrow10(), passengers: pax, luggage: {}, customer: { ...id }, ...extra } });
  if (r.s !== 201) return r;
  const v = await j(`/api/bookings/${r.d.id}/otp/verify`, { method: 'POST', c, body: { code: r.d.otp?.devOtp } });
  return { ...r, verify: v };
};

(async () => {
  // ---- rental quotes ----
  let r = await j('/api/quote', { method: 'POST', body: { tripType: 'rental', rentalPackage: '8h80', from: CP, pickupAt: tomorrow10() } });
  ok(r.s === 200 && r.d.fare.lines[0].amount === 2199 && r.d.fare.total === 2199, 'rental quote 8h/80km = ₹2,199 incl. GST, no drop needed', r.d);
  r = await j('/api/quote', { method: 'POST', body: { tripType: 'rental', from: CP, pickupAt: at(3) } }); ok(r.s === 400, 'rental without package rejected');
  r = await j('/api/quote', { method: 'POST', body: { tripType: 'rental', rentalPackage: '4h40', from: CP, to: { name: 'Agra', lat: 27.17, lng: 78.0 }, pickupAt: at(3) } }); ok(r.s === 400, 'rental drop outside NCR rejected');
  r = await j('/api/quote', { method: 'POST', body: { tripType: 'rental', rentalPackage: '4h40', from: CP, pickupAt: tomorrow10().replace('T10:', 'T20:') } });
  ok(r.d.fare.lines.some((l) => l.label === 'Driver night allowance' && l.amount === 300), '4 h rental from 20:00 runs past 22:00 → ₹300 night allowance', r.d.fare.lines);
  r = await j('/api/config'); ok(r.d.rateCard.rentalPackages.length === 4, 'packages published in config');

  // ---- accounts ----
  r = await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } }); const owner = r.d.token;
  const desk = await signup('Priya Travel Desk', '9811111111', 'desk@acme.example');
  const emp = await signup('Rahul Employee', '9822222222', 'rahul@acme.example');
  const solo = await signup('Solo Customer', '9833333333', 'solo@example.com');

  // ---- company setup (owner) ----
  r = await j('/api/admin/companies', { method: 'POST', t: owner, body: { name: 'Acme Pvt Ltd', gstin: 'BADGSTIN' } }); ok(r.s === 400, 'bad GSTIN rejected');
  r = await j('/api/admin/companies', { method: 'POST', t: owner, body: { name: 'Acme Pvt Ltd', gstin: '07AAACS1234A1Z5', address: 'Nehru Place, New Delhi', state: 'Delhi', email: 'accounts@acme.example', creditLimit: 6000, adminName: 'Priya', adminPhone: '9811111111' } });
  ok(r.s === 200 && r.d.id, 'owner creates company with travel-desk admin'); const coId = r.d.id;
  r = await j('/api/admin/companies', { method: 'POST', t: owner, body: { name: 'Other Co', adminPhone: '9811111111' } }); ok(r.s === 400, 'same mobile cannot join two companies');
  r = await j('/api/auth/me', { c: desk }); ok(r.d.company?.name === 'Acme Pvt Ltd' && r.d.company.role === 'admin', 'desk account shows company + admin role');

  // ---- travel desk adds employee ----
  r = await j('/api/company/members', { method: 'POST', c: desk, body: { name: 'Rahul', phone: '9822222222' } }); ok(r.s === 200, 'travel desk adds employee');
  r = await j('/api/company/members', { method: 'POST', c: emp, body: { name: 'X', phone: '9844444444' } }); ok(r.s === 403, 'employee cannot add members');
  r = await j('/api/company', { c: emp }); ok(r.s === 200 && r.d.role === 'booker' && r.d.members === null, 'employee sees company portal without member list');
  r = await j('/api/company', { c: solo }); ok(r.s === 403, 'non-member has no company portal');

  // ---- company rental booking ----
  r = await book(solo, { tripType: 'rental', rentalPackage: '4h40', billing: 'company' }); ok(r.s === 403, 'non-member cannot bill a company');
  r = await book(emp, { tripType: 'rental', rentalPackage: '8h80', billing: 'company' });
  ok(r.s === 201 && r.d.status === 'confirmed' && r.d.billing === 'company' && r.d.verified, 'employee books rental billed to company → confirmed at once (account already verified), no UPI', r.verify?.d);
  const cb = r.d.id;
  r = await j(`/api/bookings/${cb}`, { c: emp }); ok(r.d.payment.status === 'company_billed' && r.d.invoiceNo && r.d.rental.label === '8 hours / 80 km' && r.d.company.name === 'Acme Pvt Ltd', 'invoice issued immediately, booking shows package + company', r.d);
  r = await j(`/api/bookings/${cb}/payment`, { c: emp }); ok(r.s === 400, 'no UPI payment asked for company booking');
  r = await j(`/api/bookings/${cb}/invoice`, { c: emp });
  ok(r.s === 200 && r.d.buyer.type === 'company' && r.d.buyer.gstin === '07AAACS1234A1Z5' && r.d.tax.length === 3 && r.d.tax[2].amount > 0 && r.d.tax[0].amount === 0 && r.d.placeOfSupply === 'Delhi' && r.d.sac === '996601', 'invoice to Delhi company from UP supplier: IGST 5% (inter-state), place of supply Delhi, rental SAC 996601', r.d.buyer);
  r = await j(`/api/bookings/${cb}`, { c: desk }); ok(r.s === 200, 'travel desk can open employee booking');
  r = await j(`/api/bookings/${cb}`, { c: solo }); ok(r.s === 403, 'outsider cannot open company booking');

  // credit limit 6000: 1995 used; next 8h80 (1995) ok → 3990; third (1995) → 5985 ok; 4th → over
  r = await book(emp, { tripType: 'rental', rentalPackage: '12h120', billing: 'company' }); ok(r.s === 201, 'second company booking within credit');
  r = await book(emp, { tripType: 'rental', rentalPackage: '8h80', billing: 'company' }); ok(r.s === 400 && /credit limit/.test(r.d.error), 'credit limit blocks booking', r.d);

  // ---- trip end with extras (company) ----
  await j(`/api/admin/bookings/${cb}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await j(`/api/admin/bookings/${cb}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });
  r = await j(`/api/admin/bookings/${cb}/status`, { method: 'POST', t: owner, body: { status: 'completed', actualKm: 96.4, actualHours: 9.3 } });
  ok(r.s === 200 && r.d.rental.extras.total === 588 && r.d.rental.extras.status === 'billed' && r.d.rental.extras.invoiceNo, 'company rental extras (17 km × ₹14 + 2 h × ₹175 = ₹588 incl. GST) billed with supplementary invoice', r.d.rental);

  // ---- statement ----
  r = await j('/api/company', { c: desk }); const st = r.d.statement;
  ok(st.lines.length === 3 && st.lines.some((l) => l.kind === 'Rental extras') && r.d.members.length === 2, 'monthly statement: 2 trips + rental extras, 2 members', st);
  r = await j('/api/company', { c: emp }); ok(r.d.statement.lines.every((l) => l.employee === 'Rahul Employee'), 'employee statement shows only own trips');
  const unpaidBefore = (await j(`/api/admin/companies/${coId}`, { t: owner })).d.unpaid;
  r = await j(`/api/admin/companies/${coId}/statement-paid`, { method: 'POST', t: owner, body: { month: st.month, ref: 'NEFT123' } }); ok(r.s === 200, 'owner marks statement paid');
  r = await j(`/api/admin/companies/${coId}`, { t: owner }); ok(unpaidBefore > 0 && r.d.unpaid === 0 && r.d.statement.paidAt, 'unpaid balance cleared after payment', { unpaidBefore, after: r.d.unpaid });
  r = await book(emp, { tripType: 'rental', rentalPackage: '8h80', billing: 'company' }); ok(r.s === 201, 'credit available again after statement paid');

  // ---- personal rental extras ----
  r = await book(solo, { tripType: 'rental', rentalPackage: '4h40' }); ok(r.s === 201 && r.verify.d.status === 'payment_pending', 'personal rental goes to UPI payment');
  const pb = r.d.id;
  await j(`/api/admin/bookings/${pb}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: '512345678901', force: true } });
  await j(`/api/admin/bookings/${pb}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await j(`/api/admin/bookings/${pb}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });
  r = await j(`/api/admin/bookings/${pb}/status`, { method: 'POST', t: owner, body: { status: 'completed', actualKm: 52, actualHours: 4.1 } });
  ok(r.d.rental.extras.status === 'due' && r.d.rental.extras.total === 168, 'personal extras due: 12 km × ₹14 = ₹168 incl. GST (4.1 h within grace)', r.d.rental.extras);
  // A dynamic QR carries the amount (am=); a merchant static QR can't, so the customer types it (fixedAmount:false). Either is a valid QR for ₹168.
  r = await j(`/api/bookings/${pb}/payment?extra=1`, { c: solo }); ok(r.s === 200 && r.d.amount === 168 && r.d.qr && (r.d.upiLink.includes('am=168.00') || r.d.fixedAmount === false), 'customer gets UPI QR for extra charges');
  r = await j(`/api/admin/bookings/${pb}/extra-paid`, { method: 'POST', t: owner, body: { method: 'Cash' } }); ok(r.s === 200 && r.d.invoiceNo, 'office marks extras paid → supplementary invoice');
  r = await j(`/api/bookings/${pb}/invoice`, { c: solo }); ok(r.d.extra?.invoiceNo && r.d.extra.total === 168 && r.d.buyer.type === 'individual', 'invoice includes supplementary extras invoice', r.d.extra);
  r = await j(`/api/bookings/${pb}/payment?extra=1`, { c: solo }); ok(r.s === 400, 'no extras due after payment');

  // ---- normal one-way still works ----
  r = await book(solo, { tripType: 'oneway', to: NOIDA }); ok(r.s === 201 && r.verify.d.status === 'payment_pending', 'one-way booking unchanged');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
