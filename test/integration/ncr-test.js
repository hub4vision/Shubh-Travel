// Phase 1 scope: Delhi-NCR-only. Pickup, drop and stops must be within NCR; outstation drops are rejected.
// Runs against a server started with NCR_ONLY=1 (the production default).
// Usage: node ncr-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const CP = { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 };      // in NCR
const NOIDA = { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 };   // in NCR
const AGRA = { name: 'Agra', lat: 27.1751, lng: 78.0421 };               // outstation
const JAIPUR = { name: 'Jaipur', lat: 26.9124, lng: 75.7873 };           // outstation
const base = (over) => ({ from: CP, to: NOIDA, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'NCR Tester', age: 35, gender: 'M' }], luggage: {}, customer: { name: 'NCR Tester', idType: 'pan', idNumber: 'ABCPE1234F' }, ...over });

(async () => {
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'NCR Tester', phone: '9833344455', email: 'ncr@example.com', password: 'ncrtest26x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;

  r = await j('/api/bookings', { method: 'POST', c, body: base() });
  ok(r.s === 201, 'NCR → NCR booking is accepted', { s: r.s, e: r.d?.error });

  r = await j('/api/bookings', { method: 'POST', c, body: base({ tripType: 'oneway', to: AGRA }) });
  ok(r.s === 400 && /NCR|outstation/i.test(r.d?.error || ''), 'one-way to Agra (outstation) is rejected', r.d?.error);

  r = await j('/api/bookings', { method: 'POST', c, body: base({ tripType: 'roundtrip', to: JAIPUR, days: 2 }) });
  ok(r.s === 400 && /NCR|outstation/i.test(r.d?.error || ''), 'round trip to Jaipur (outstation) is rejected', r.d?.error);

  r = await j('/api/bookings', { method: 'POST', c, body: base({ to: NOIDA, stops: [AGRA] }) });
  ok(r.s === 400 && /NCR|stop/i.test(r.d?.error || ''), 'a stop outside NCR is rejected', r.d?.error);

  // autocomplete suggests NCR places only
  r = await j('/api/places?q=Connaught');
  ok(r.s === 200 && Array.isArray(r.d) && r.d.length > 0, 'autocomplete returns NCR places', r.d?.length);
  r = await j('/api/places?q=Agra');
  const anyOutstation = (r.d || []).some((p) => p.lat < 27.95 || p.lat > 29.25 || p.lng < 76.6 || p.lng > 77.95);
  ok(!anyOutstation, 'autocomplete does not suggest outstation places', r.d);

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
