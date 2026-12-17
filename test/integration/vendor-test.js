// V2 vendor accounts + inventory: register/login, add cars with per-km price, ownership isolation, owner suspend.
// Usage: node vendor-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.v ? { 'X-Vendor-Token': o.v } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;

  // register
  let r = await j('/api/vendor/register', { method: 'POST', body: { name: 'Vendor One', phone: '9811100001', email: 'vendor1@example.com', password: 'vendor2026x', companyName: 'One Fleet', gstin: '09ABCDE1234F1Z5' } });
  ok(r.s === 201 && r.d.token && r.d.vendor.id, 'vendor can register and gets a token', r.d.vendor);
  const v1 = r.d.token;
  ok(r.d.vendor.name === 'Vendor One' && r.d.vendor.companyName === 'One Fleet', 'vendor profile returned (decrypted)', r.d.vendor);

  // duplicate register blocked
  r = await j('/api/vendor/register', { method: 'POST', body: { name: 'Dup', phone: '9811100001', email: 'other@example.com', password: 'vendor2026x' } });
  ok(r.s === 409, 'duplicate mobile is rejected');

  // login
  r = await j('/api/vendor/login', { method: 'POST', body: { login: 'vendor1@example.com', password: 'wrong' } });
  ok(r.s === 401, 'wrong password rejected');
  r = await j('/api/vendor/login', { method: 'POST', body: { login: '9811100001', password: 'vendor2026x' } });
  ok(r.s === 200 && r.d.token, 'vendor can log in by mobile');

  // me
  r = await j('/api/vendor/me', { v: v1 });
  ok(r.s === 200 && r.d.email === 'vendor1@example.com', 'vendor/me returns the profile');

  // add a car with per-km price
  r = await j('/api/vendor/vehicles', { method: 'POST', v: v1, body: { number: 'DL8CAF2211', model: 'Honda Amaze', carType: 'sedan', pricePerKm: 14.5, seats: 4, driverName: 'Ravi', driverPhone: '9811100009' } });
  ok(r.s === 200 && r.d.number === 'DL8CAF2211', 'vendor can add a car');
  r = await j('/api/vendor/vehicles', { v: v1 });
  ok(r.s === 200 && r.d.length === 1 && r.d[0].pricePerKm === 14.5 && r.d[0].carType === 'sedan', 'car shows in inventory with per-km price', r.d[0]);

  // update the same car (change price)
  await j('/api/vendor/vehicles', { method: 'POST', v: v1, body: { number: 'DL8CAF2211', model: 'Honda Amaze', carType: 'sedan', pricePerKm: 16 } });
  r = await j('/api/vendor/vehicles', { v: v1 });
  ok(r.d.length === 1 && r.d[0].pricePerKm === 16, 'editing a car updates it (no duplicate)', r.d[0]);

  // invalid price rejected
  r = await j('/api/vendor/vehicles', { method: 'POST', v: v1, body: { number: 'DL8CAF2212', pricePerKm: 99999 } });
  ok(r.s === 400, 'invalid per-km price is rejected');

  // second vendor cannot claim vendor 1's car number, and sees none of vendor 1's cars
  const v2 = (await j('/api/vendor/register', { method: 'POST', body: { name: 'Vendor Two', phone: '9811100002', email: 'vendor2@example.com', password: 'vendor2026x' } })).d.token;
  r = await j('/api/vendor/vehicles', { method: 'POST', v: v2, body: { number: 'DL8CAF2211', pricePerKm: 10 } });
  ok(r.s === 400, "a car registered to another vendor can't be claimed");
  r = await j('/api/vendor/vehicles', { v: v2 });
  ok(r.s === 200 && r.d.length === 0, 'a vendor sees only its own cars');

  // owner sees vendors + car counts
  r = await j('/api/admin/vendors', { t: owner });
  ok(r.s === 200 && r.d.length >= 2, 'owner can list vendors');
  const o1 = r.d.find((x) => x.email === 'vendor1@example.com');
  ok(o1 && o1.cars === 1, 'owner sees the vendor car count', o1 && o1.cars);

  // owner suspends vendor 1 → login blocked and token rejected
  r = await j(`/api/admin/vendors/${o1.id}/status`, { method: 'POST', t: owner, body: { status: 'suspended' } });
  ok(r.s === 200 && r.d.status === 'suspended', 'owner can suspend a vendor');
  r = await j('/api/vendor/login', { method: 'POST', body: { login: '9811100001', password: 'vendor2026x' } });
  ok(r.s === 403, 'suspended vendor cannot log in');
  r = await j('/api/vendor/me', { v: v1 });
  ok(r.s === 401, "suspended vendor's old token is rejected");

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
