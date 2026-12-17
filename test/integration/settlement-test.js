// Driver settlement: payout captured on assign, per-trip edit, settle, and the owner-view balance (owe driver vs driver owes you).
// Usage: node settlement-test.js <baseUrl>
const B = process.argv[2];
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  → ' + JSON.stringify(extra).slice(0, 200))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const VEH = 'DL1CAB1234';

// Make a completed trip on VEH; payMethod drives the auto pay-mode (UPI → online, Cash → cash). Returns {id,total}.
async function completedTrip(owner, n, payMethod) {
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Settle ' + n, phone: '98765432' + String(n).padStart(2, '0'), email: `settle${n}@example.com`, password: 'settle2026x' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp?.devOtp } });
  const c = r.d.token;
  const b = await j('/api/bookings', { method: 'POST', c, body: { from: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 }, to: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, pickupAt: new Date(Date.now() + 3 * 3600e3).toISOString(), passengers: [{ title: 'Mr', name: 'Settle ' + n, age: 40, gender: 'M' }], luggage: {}, customer: { name: 'Settle ' + n, idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const id = b.d.id;
  await j(`/api/bookings/${id}/otp/verify`, { method: 'POST', c, body: { code: b.d.otp?.devOtp } });
  await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: payMethod, ref: '5999999999' + n, force: true } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: VEH } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } });
  await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'completed' } });
  return { id, total: b.d.total };
}
const find = (data, id) => data.drivers.flatMap((d) => d.trips).find((t) => t.id === id);

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;

  const online = await completedTrip(owner, 1, 'UPI');   // business holds the fare → owe driver the payout
  const cash = await completedTrip(owner, 2, 'Cash');     // driver holds the cash → driver owes us (fare − payout)

  let r = await j('/api/admin/settlements', { t: owner });
  ok(r.s === 200 && Array.isArray(r.d.drivers), 'settlements endpoint returns driver groups');
  const pct = r.d.payoutPct;
  const expOnlinePayout = Math.round((online.total * pct) / 100);
  const expCashPayout = Math.round((cash.total * pct) / 100);

  const tOnline = find(r.d, online.id), tCash = find(r.d, cash.id);
  ok(tOnline && tOnline.payout === expOnlinePayout, `online trip payout = ${pct}% of fare`, tOnline && { payout: tOnline.payout, exp: expOnlinePayout });
  ok(tOnline && tOnline.payMode === 'online', 'online trip pay mode auto-detected', tOnline && tOnline.payMode);
  ok(tOnline && tOnline.net === expOnlinePayout, 'online trip balance = +payout (you owe the driver)', tOnline && tOnline.net);
  ok(tCash && tCash.payMode === 'cash', 'cash trip pay mode auto-detected', tCash && tCash.payMode);
  ok(tCash && tCash.net === -(cash.total - expCashPayout), 'cash trip balance = −(fare − payout) (driver owes you)', tCash && tCash.net);

  // driver group aggregate: 2 pending trips, net = online payout − (cash fare − cash payout)
  const grp = r.d.drivers.find((d) => d.vehicle.number === VEH);
  const expNet = expOnlinePayout - (cash.total - expCashPayout);
  ok(grp && grp.pending.trips === 2, 'driver has 2 pending trips', grp && grp.pending.trips);
  ok(grp && grp.pending.net === expNet, 'driver pending net nets online vs cash', grp && { net: grp.pending.net, exp: expNet });
  ok(grp && grp.pending.cash === cash.total, 'cash held by driver = cash trip fare', grp && grp.pending.cash);

  // edit one trip's payout
  r = await j(`/api/admin/bookings/${online.id}/settlement`, { method: 'POST', t: owner, body: { driverPayout: 111, payMode: 'online' } });
  ok(r.s === 200 && r.d.settlement?.payout === 111, 'per-trip payout can be edited', r.d.settlement);
  r = await j('/api/admin/settlements', { t: owner });
  ok(find(r.d, online.id)?.net === 111, 'edited payout reflected in the balance');

  // settle: marks all pending completed trips for the cab as settled
  r = await j(`/api/admin/settlements/${VEH}/settle`, { method: 'POST', t: owner, body: {} });
  ok(r.s === 200 && r.d.settled === 2, 'settle marks all pending trips settled', r.d);
  r = await j('/api/admin/settlements', { t: owner });
  const grp2 = r.d.drivers.find((d) => d.vehicle.number === VEH);
  ok(grp2 && grp2.pending.trips === 0 && grp2.settled.trips === 2, 'after settling, nothing pending', grp2 && { pending: grp2.pending.trips, settled: grp2.settled.trips });

  // settling again fails (nothing pending); editing a settled trip is refused
  r = await j(`/api/admin/settlements/${VEH}/settle`, { method: 'POST', t: owner, body: {} });
  ok(r.s === 400, 'settling with nothing pending is refused');
  r = await j(`/api/admin/bookings/${online.id}/settlement`, { method: 'POST', t: owner, body: { driverPayout: 50 } });
  ok(r.s === 400, 'editing a settled trip is refused');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
