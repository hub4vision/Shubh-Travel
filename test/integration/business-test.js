// Full business scenarios: every transfer and rental type, with test data, from quote to invoice.
// Usage: node business-test.js <baseUrl>   (local server only – uses the dev owner login)
const B = process.argv[2];
let fails = 0;
const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c || x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const j = async (p, o = {}) => {
  const h = { 'Content-Type': 'application/json', ...(o.c ? { 'X-Customer-Token': o.c } : {}), ...(o.t ? { Authorization: 'Bearer ' + o.t } : {}) };
  const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const P = {
  noida: { name: 'Noida Sector 18', lat: 28.5708, lng: 77.3261 }, cp: { name: 'Connaught Place', lat: 28.6315, lng: 77.2167 },
  gurgaon: { name: 'Gurugram Cyber City', lat: 28.4950, lng: 77.0890 }, agra: { name: 'Agra', lat: 27.1767, lng: 78.0081 },
  jaipur: { name: 'Jaipur', lat: 26.9124, lng: 75.7873 }, shimla: { name: 'Shimla', lat: 31.1048, lng: 77.1734 }, alwar: { name: 'Alwar', lat: 27.5530, lng: 76.6346 },
  akshardham: { name: 'Akshardham Temple', lat: 28.6127, lng: 77.2773 }, indiagate: { name: 'India Gate', lat: 28.6129, lng: 77.2295 }, lucknow: { name: 'Lucknow', lat: 26.8467, lng: 80.9462 },
};
// pickup times in IST at a fixed hour, a few days ahead (so night/day rules are predictable)
const at = (daysAhead, hh, mm = 0) => { const d = new Date(Date.now() + daysAhead * 864e5); const ist = new Date(d.getTime() + 330 * 60000); ist.setUTCHours(hh, mm, 0, 0); return new Date(ist.getTime() - 330 * 60000).toISOString(); };
const lead = { title: 'Mr', name: 'Biz Tester', age: 40, gender: 'M', type: 'adult' };
const rs = (n) => Math.round(n);

(async () => {
  const owner = (await j('/api/admin/login', { method: 'POST', body: { username: 'owner', password: 'admin123' } })).d.token;
  let r = await j('/api/auth/register', { method: 'POST', body: { name: 'Biz Tester', phone: '9876522233', email: 'biz@example.com', password: 'biz2026xx' } });
  r = await j('/api/auth/verify', { method: 'POST', body: { customerId: r.d.customerId, code: r.d.otp.devOtp } }); let c = r.d.token;
  // a customer may book at most 10 times an hour (anti-abuse), so the scenarios use a few customers
  const newCust = async (n) => { let x = await j('/api/auth/register', { method: 'POST', body: { name: 'Biz Tester ' + n, phone: '98765222' + (40 + n), email: `biz${n}@example.com`, password: 'biz2026xx' } }); x = await j('/api/auth/verify', { method: 'POST', body: { customerId: x.d.customerId, code: x.d.otp.devOtp } }); return x.d.token; };
  const allCust = [c];
  const cfg = (await j('/api/config')).d; const rc = cfg.rateCard;
  const car = (await j('/api/admin/vehicles', { t: owner })).d[0];

  // book → pay → confirm → assign → start → GPS → complete → invoice
  async function fullTrip(label, body, { complete = {}, expectTotal, check } = {}) {
    let q = await j('/api/quote', { method: 'POST', body: { ...body, passengers: (body.passengers || [lead]).length } });
    if (q.s !== 200) { ok(false, `${label}: quote`, q.d); return null; }
    if (expectTotal != null) ok(q.d.fare.total === expectTotal, `${label}: fare ₹${q.d.fare.total} (expected ₹${expectTotal})`, q.d.fare.lines);
    if (check) check(q.d.fare, q.d);
    const b = await j('/api/bookings', { method: 'POST', c, body: { passengers: [lead], luggage: {}, customer: { name: 'Biz Tester', idType: 'pan', idNumber: 'ABCPE1234F' }, ...body } });
    if (b.s !== 201) { ok(false, `${label}: booking`, b.d); return null; }
    const id = b.d.id;
    ok(b.d.total === q.d.fare.total, `${label}: booked ${id}, price same as quote`);
    r = await j(`/api/bookings/${id}/payment`, { method: 'POST', c, body: { ref: '5' + String(Date.now()).slice(-11) } }); ok(r.d?.status === 'payment_review', `${label}: customer paid (UTR)`, r.d);
    r = await j(`/api/admin/bookings/${id}/confirm-payment`, { method: 'POST', t: owner, body: { method: 'UPI', ref: 'TEST' } }); ok(r.s === 200, `${label}: owner confirmed payment`, r.d);
    r = await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'assigned', vehicleNumber: car.number } }); ok(r.s === 200, `${label}: cab assigned`, r.d);
    r = await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'on_trip' } }); ok(r.s === 200, `${label}: trip started`, r.d);
    await fetch(`${B}/gps/osmand?id=${encodeURIComponent(car.gps_device_id || car.gpsDeviceId || 'dzire01')}&lat=${body.from?.lat || 28.6}&lon=${body.from?.lng || 77.2}&timestamp=${Math.floor(Date.now() / 1000)}&speed=20`);
    r = await j(`/api/admin/bookings/${id}/status`, { method: 'POST', t: owner, body: { status: 'completed', ...complete } }); ok(r.s === 200, `${label}: trip completed`, r.d);
    const inv = await j(`/api/bookings/${id}/invoice`, { c });
    const taxSum = (inv.d?.tax || []).reduce((a, t) => a + t.amount, 0);
    const fz = inv.d?.booking?.fare || {};
    ok(inv.s === 200 && inv.d.invoiceNo && Math.abs(fz.subtotal + taxSum - fz.total) < 0.02, `${label}: GST invoice ${inv.d?.invoiceNo} adds up (taxable ₹${fz.subtotal} + GST ₹${rs(taxSum * 100) / 100} = ₹${fz.total})`, inv.d);
    return { id, q: q.d, inv: inv.d };
  }

  // 1. City transfer inside UP (Noida → Noida? use Noida → CP): UP supplier, UP pickup → CGST+SGST
  let x = await fullTrip('City transfer Noida → CP (day)', { from: P.noida, to: P.cp, pickupAt: at(3, 10) }, {
    check: (f) => ok(f.lines[0].label === 'Base fare' && f.lines.some((l) => /Distance charge/.test(l.label)) && !f.lines.some((l) => /Night/.test(l.label)) && f.gstIncluded, 'city fare: base + km + time, no night, GST included', f.lines),
  });
  if (x) ok(x.inv.placeOfSupply === 'Uttar Pradesh' && x.inv.tax[0].amount > 0 && x.inv.tax[2].amount === 0, 'Noida pickup: CGST + SGST (intra-state UP)', x.inv.tax);
  // 2. Delhi pickup → IGST
  x = await fullTrip('City transfer CP → Gurugram', { from: P.cp, to: P.gurgaon, pickupAt: at(3, 11) });
  if (x) ok(x.inv.placeOfSupply === 'Delhi' && x.inv.tax[2].amount > 0 && x.inv.tax[0].amount === 0, 'Delhi pickup: IGST (inter-state)', x.inv.tax);
  // 3. Night
  await fullTrip('Night city transfer', { from: P.noida, to: P.cp, pickupAt: at(3, 23, 30) }, { check: (f) => ok(f.lines.some((l) => /Night charge/.test(l.label) && l.amount === rc.nightCharge), `night charge ₹${rc.nightCharge}`, f.lines) });
  // 4. Airport both ways
  await fullTrip('Airport: Noida → IGI T3 (flight AI101)', { tripType: 'airport', airportDir: 'to', terminal: 'T3', flight: 'AI101', from: P.noida, pickupAt: at(3, 9) }, {
    check: (f) => ok(f.airport?.terminal === 'T3' && rc.airport.slabs.some((s) => s.price === f.lines[0].amount) && f.airport.freeWaitMin === rc.waitingFreeMin, `airport fare = distance band price ₹${f.lines[0].amount}`, f) });
  await fullTrip('Airport: IGI T1 → Gurugram', { tripType: 'airport', airportDir: 'from', terminal: 'T1', flight: '6E2134', to: P.gurgaon, pickupAt: at(3, 14) }, {
    check: (f) => ok(f.airport.dir === 'from' && f.airport.freeWaitMin === rc.airport.freeWaitPickupMin, `airport pickup: ${rc.airport.freeWaitPickupMin} min free waiting`, f.airport) });
  r = await j('/api/quote', { method: 'POST', body: { tripType: 'airport', airportDir: 'to', terminal: 'T3', from: P.agra, pickupAt: at(3, 9) } }); ok(r.s === 400, 'airport transfer from outside NCR refused', r.d);
  // 5. Outstation fixed routes
  await fullTrip('Outstation one way: Noida → Agra (fixed)', { from: P.noida, to: P.agra, pickupAt: at(4, 8) }, { expectTotal: 2899 });
  await fullTrip('Outstation one way: CP → Shimla (hill, fixed)', { from: P.cp, to: P.shimla, pickupAt: at(4, 7) }, { expectTotal: 4199 });
  // 6. Outstation per-km (not a popular route)
  await fullTrip('Outstation one way: Gurugram → Alwar (per km)', { from: P.gurgaon, to: P.alwar, pickupAt: at(4, 9) }, {
    check: (f) => { const d = f.lines.find((l) => /Distance charge/.test(l.label)); ok(d && f.lines.some((l) => /Driver allowance/.test(l.label)) && Math.abs(d.amount - f.totalKm * rc.outstationPerKm) < 1, `per-km ₹${rc.outstationPerKm} × ${rs(f.totalKm)} km + driver allowance`, f.lines); } });
  // long drive: allowance per 12 h of driving
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.lucknow, pickupAt: at(4, 6) } });
  ok(r.s === 200 && r.d.fare.lines.some((l) => /Driver allowance/.test(l.label)), `long one way (Lucknow ${rs(r.d?.fare?.totalKm)} km, ~${rs((r.d?.fare?.durationMin || 0) / 60)} h): allowance per 12 h`, r.d?.fare?.lines);
  // 7. Round trip
  await fullTrip('Round trip 2 days: Noida ⇄ Jaipur', { from: P.noida, to: P.jaipur, tripType: 'roundtrip', days: 2, pickupAt: at(5, 7) }, {
    check: (f) => { const d = f.lines.find((l) => /Distance charge/.test(l.label)); ok(f.tripType === 'roundtrip' && d && d.amount >= rc.outstationMinKm * 2 * rc.outstationPerKm - 1 && f.lines.find((l) => /Driver allowance/.test(l.label)).amount === 2 * rc.driverAllowancePerDay, 'round trip: min 250 km/day, 2 days allowance', f.lines); } });
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.agra, tripType: 'roundtrip', days: 1, pickupAt: at(5, 7) } }); ok(r.s === 200 && !r.d.fare.fixedRoute, 'round trip never uses one-way fixed price');
  // 8. Stops
  await fullTrip('One way with 2 stops', { from: P.noida, to: P.cp, stops: [P.akshardham, P.indiagate], pickupAt: at(3, 12) }, { check: (f) => ok(f.stops === 2 && f.lines.some((l) => /Stops on the way \(2\)/.test(l.label)), 'stop charge on bill', f.lines) });
  c = await newCust(1); allCust.push(c);
  // 9. Hourly rental with extras → supplementary invoice
  let rent = await fullTrip('Hourly rental 4 h / 40 km (used 52 km, 4 h 30 m)', { tripType: 'rental', rentalPackage: '4h40', from: P.noida, pickupAt: at(3, 10) }, {
    expectTotal: rc.rentalPackages.find((p) => p.key === '4h40').price, complete: { actualKm: 52, actualHours: 4.5 } });
  if (rent) {
    r = await j(`/api/bookings/${rent.id}`, { c });
    const exp = 12 * rc.rentalExtraKm + 1 * rc.rentalExtraHour;
    ok(r.d.rental.extras?.status === 'due' && r.d.rental.extras.total === exp, `rental extras due: 12 km × ₹${rc.rentalExtraKm} + 1 h × ₹${rc.rentalExtraHour} = ₹${exp}`, r.d.rental);
    r = await j(`/api/bookings/${rent.id}/payment?extra=1`, { c }); ok(r.s === 200 && r.d.amount === exp, 'customer gets UPI QR for extras');
    r = await j(`/api/admin/bookings/${rent.id}/extra-paid`, { method: 'POST', t: owner, body: { method: 'UPI', ref: 'EXTRA1' } }); ok(r.s === 200, 'owner marks extras paid');
    r = await j(`/api/bookings/${rent.id}/invoice`, { c }); ok(r.d.extra?.invoiceNo && r.d.extra.total === exp, `supplementary invoice ${r.d.extra?.invoiceNo} for ₹${exp}`, r.d.extra);
  }
  await fullTrip('Hourly rental 8 h / 80 km into the night (within limits)', { tripType: 'rental', rentalPackage: '8h80', from: P.cp, pickupAt: at(3, 18) }, {
    complete: { actualKm: 70, actualHours: 8.2 }, check: (f) => ok(f.lines.some((l) => /night allowance/i.test(l.label) && l.amount === rc.rentalNightAllowance), 'rental into the night: driver night allowance', f.lines) });
  r = await j('/api/quote', { method: 'POST', body: { tripType: 'rental', rentalPackage: '4h40', from: P.noida, to: P.agra, pickupAt: at(3, 10) } }); ok(r.s === 400 && /within Delhi NCR/.test(r.d.error), 'rental ending outside NCR refused', r.d);
  c = await newCust(2); allCust.push(c);
  // 10. Passengers, children, luggage
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.cp, pickupAt: at(3, 10), luggage: { large: 3, small: 3 } } }); ok(r.d.fare.lines.some((l) => /Extra luggage/.test(l.label) && l.amount === 2 * rc.extraLuggagePerBag), 'extra luggage charged (2 bags over allowance)', r.d.fare.lines);
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.cp, pickupAt: at(3, 10), luggage: { large: 5 } } }); ok(r.s === 400, 'luggage over boot + carrier refused');
  r = await j('/api/bookings', { method: 'POST', c, body: { from: P.noida, to: P.cp, pickupAt: at(3, 10), passengers: [lead, { title: 'Mrs', name: '', age: 38, gender: 'F', type: 'adult' }, { title: 'Mstr', name: 'Kid', age: 7, type: 'child' }, { title: 'Miss', age: 0, type: 'child' }], luggage: {}, customer: { name: 'Biz Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  ok(r.s === 201, 'family booking: 2 adults + 2 children (7, baby)', r.d);
  r = await j('/api/bookings', { method: 'POST', c, body: { from: P.noida, to: P.cp, pickupAt: at(3, 10), passengers: [lead, lead, lead, lead, { title: 'Mstr', age: 3, type: 'child' }], luggage: {}, customer: { name: 'Biz Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } }); ok(r.s === 400, '5 people refused (children count)');
  // 11. Booking rules
  r = await j('/api/quote', { method: 'POST', body: { from: P.agra, to: P.noida, pickupAt: at(3, 10) } }); ok(r.s === 400 && /Delhi NCR/.test(r.d.error), 'pickup outside NCR refused', r.d);
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.cp, pickupAt: new Date(Date.now() + 10 * 60000).toISOString() } }); ok(r.s === 400 && /30 minutes/.test(r.d.error), 'pickup within 30 min refused', r.d);
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.cp, pickupAt: new Date(Date.now() + 100 * 864e5).toISOString() } }); ok(r.s === 400 && /90 days/.test(r.d.error), 'more than 90 days ahead refused', r.d);
  r = await j('/api/quote', { method: 'POST', body: { from: P.noida, to: P.noida, pickupAt: at(3, 10) } }); ok(r.s === 400, 'same pickup and drop refused');
  // 12. Cancellation rules
  r = await j('/api/bookings', { method: 'POST', c, body: { from: P.noida, to: P.cp, pickupAt: at(6, 10), passengers: [lead], luggage: {}, customer: { name: 'Biz Tester', idType: 'pan', idNumber: 'ABCPE1234F' } } });
  const cid = r.d.id; r = await j(`/api/bookings/${cid}/cancel`, { method: 'POST', c, body: { reason: 'plans changed' } }); ok(r.s === 200, 'customer cancels before the trip');
  r = await j(`/api/bookings/${cid}/live-link`, { c }); r = await j(`/api/bookings/${cid}`, { c }); ok(r.d.status === 'cancelled' && r.d.live.state === 'cancelled', 'cancelled booking: live link inactive', r.d.live);
  if (x) { r = await j(`/api/bookings/${x.id}/cancel`, { method: 'POST', c: allCust[0], body: {} }); ok(r.s === 400 && /no longer/.test(r.d.error), 'completed trip cannot be cancelled', r.d); }
  // 13. My bookings & owner list
  const mine = (await Promise.all(allCust.map((t) => j('/api/me/bookings', { c: t })))).flatMap((x) => x.d);
  ok(mine.length === 14 && ['airport', 'rental', 'roundtrip', 'oneway'].every((k) => mine.some((b) => b.tripType === k)), `My Bookings lists all ${mine.length} trips (one way, round trip, airport, rental)`);
  r = await j('/api/admin/bookings', { t: owner }); const all = Array.isArray(r.d) ? r.d : (r.d.bookings || r.d.rows || []);
  ok(r.s === 200 && all.length >= mine.length, `owner sees all ${all.length} bookings`, Object.keys(r.d || {}));

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
