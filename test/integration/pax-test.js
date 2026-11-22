// Passenger rules: lead adult 18+ named, others optional, children 0–11 with age, max 4 incl. children. Usage: node pax-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => { const r = await fetch(B + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); return { s: r.status, d: await r.json().catch(() => null) }; };
(async () => {
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Pax Tester', phone: '9876500011', email: 'pax@example.com', password: 'pax2026xx' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp.devOtp } }); const c = r.d.token;
  const book = (passengers) => j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, to: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, pickupAt: new Date(Date.now() + 5 * 3600e3).toISOString(), passengers, luggage: {}, customer: { name: 'Pax Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const A = (name, age, title = 'Mr') => ({ title, name, age, gender: '', type: 'adult' }), C = (age, name = '') => ({ name, age, type: 'child' });
  r = await book([A('Pax Tester', 40), A('', ''), C(5), C(0)]); ok(r.s === 201, '2 adults (2nd unnamed) + 2 children (5 yrs, baby) accepted', r.d);
  const id = r.d.id; r = await j(`/api/bookings/${id}`, { c }); ok(r.d.passengers.filter((p) => p.type === 'child').map((p) => p.age).join() === '5,0', 'child ages stored', r.d.passengers);
  r = await book([A('Pax Tester', 40), C(4), C(6), C(8), C(10)]); ok(r.s === 400 && /every child/.test(r.d.error), '5 people refused – children count as passengers', r.d);
  r = await book([A('', 40), C(5)]); ok(r.s === 400 && /lead passenger/.test(r.d.error), 'lead passenger name required', r.d);
  r = await book([A('Teen Lead', 16)]); ok(r.s === 400 && /18/.test(r.d.error), 'lead must be 18+', r.d);
  r = await book([A('Pax Tester', 40), C(14)]); ok(r.s === 400 && /0–11/.test(r.d.error), 'child must be 0–11', r.d);
  r = await book([A('Pax Tester', 40), C('')]); ok(r.s === 400 && /child/.test(r.d.error), 'child age required', r.d);
  r = await book([A('Pax Tester', 40), A('Kid as adult', 8)]); ok(r.s === 400 && /12 years/.test(r.d.error), '8-year-old cannot be entered as adult', r.d);
  r = await book([A('No Title', 40, '')]); ok(r.s === 400 && /title/.test(r.d.error), 'lead title required', r.d);
  r = await book([A('Mrs Lead', 40, 'Mrs'), { title: 'Miss', name: 'Kid', age: 6 }]); ok(r.s === 201, 'title sets gender; no type + age 6 read as child', r.d);
  r = await j(`/api/bookings/${r.d.id}`, { c }); ok(r.d.passengers[0].gender === 'F' && r.d.passengers[1].type === 'child' && r.d.passengers[1].title === 'Miss', 'Mrs → female, Miss child stored', r.d.passengers);
  r = await book([A('Wrong', 40, 'Mstr')]); ok(r.s === 400, 'child title not allowed for adult lead', r.d);
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
