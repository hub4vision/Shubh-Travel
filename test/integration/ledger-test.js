// Profit ledger: per-trip fare → taxable + GST − driver payout − gateway fee = margin; gateway fee only on gateway payments.
// Usage: node ledger-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
async function completedTrip(owner, n, payMethod) {
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Ledger ' + n, phone: '98712345' + String(n).padStart(2, '0'), email: `ledger${n}@example.com`, password: 'ledger2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Ledger ' + n, age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Ledger ' + n, idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: payMethod, ref: '5777777777' + n, force: true } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: 'DL1CAB1234' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'completed' } });
  return id;
}

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  const gw = await completedTrip(owner, 1, 'Razorpay UPI');  // gateway payment → fee applies
  const cash = await completedTrip(owner, 2, 'Cash');         // cash → no gateway fee

  const r = await j('/api/admin/ledger?period=all', { t: owner });
  ok(r.s === 200 && Array.isArray(r.d.trips), 'ledger endpoint returns trips + totals');
  const feePct = r.d.feePct;
  const tGw = r.d.trips.find((x) => x.id === gw), tCash = r.d.trips.find((x) => x.id === cash);

  ok(tGw && tGw.taxable + tGw.gst === tGw.total, 'taxable + GST = fare (GST is passed through, not profit)', tGw && { taxable: tGw.taxable, gst: tGw.gst, total: tGw.total });
  ok(tGw && tGw.fee === Math.round((tGw.total * feePct) / 100) && tGw.fee > 0, `gateway payment charges a ${feePct}% fee`, tGw && tGw.fee);
  ok(tCash && tCash.fee === 0, 'cash payment has no gateway fee', tCash && tCash.fee);
  ok(tGw && tGw.margin === tGw.taxable - tGw.payout - tGw.fee, 'margin = taxable − payout − fee', tGw && { margin: tGw.margin, taxable: tGw.taxable, payout: tGw.payout, fee: tGw.fee });

  // totals are the sum of the listed trips
  const sum = (k) => r.d.trips.reduce((a, x) => a + x[k], 0);
  ok(r.d.totals.margin === sum('margin') && r.d.totals.taxable === sum('taxable') && r.d.totals.gst === sum('gst') && r.d.totals.fee === sum('fee'), 'totals equal the sum of the trips', r.d.totals);
  ok(r.d.totals.trips === r.d.trips.length, 'trip count matches', r.d.totals.trips);

  // period filtering: "today" (trips completed now) includes them; "lastmonth" excludes them
  const today = await j('/api/admin/ledger?period=today', { t: owner });
  ok(today.d.totals.trips >= 2, '"today" period includes trips completed just now', today.d.totals.trips);
  const last = await j('/api/admin/ledger?period=lastmonth', { t: owner });
  ok(!last.d.trips.some((x) => x.id === gw || x.id === cash), '"last month" excludes trips completed today');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
