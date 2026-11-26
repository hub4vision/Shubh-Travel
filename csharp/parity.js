// Parity check: run many trip vectors + ID/phone cases through BOTH the JavaScript engine (server/fare.js,
// server/validate.js) and the compiled C# worker, and fail on any difference.
// Usage: node csharp/parity.js     (needs the DLL built in csharp/build and `dotnet` on PATH)
const fareJs = require('../server/fare');
const V = require('../server/validate');
const { rateCard } = require('../server/config');
const core = require('../server/corebridge');
const rc = rateCard.dzire;
let fails = 0, n = 0;

const canon = (x) => JSON.stringify(x, Object.keys(x || {}).length ? null : undefined);
const sortKeys = (o) => (Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])])) : o);
const eq = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));

async function same(label, fn, jsVal, build) {
  n++;
  let cs, err = null;
  try { cs = await build(); } catch (e) { err = e.message; }
  if (jsVal.__err) {
    if (err === jsVal.__err) return;
    fails++; console.log(`FAIL ${label}: JS error "${jsVal.__err}" vs C# ${err ? '"' + err + '"' : JSON.stringify(cs)}`);
    return;
  }
  if (err) { fails++; console.log(`FAIL ${label}: JS ok but C# error "${err}"`); return; }
  if (!eq(jsVal, cs)) { fails++; console.log(`FAIL ${label}\n  JS: ${JSON.stringify(jsVal).slice(0, 400)}\n  C#: ${JSON.stringify(cs).slice(0, 400)}`); }
}
const tryJs = (fn) => { try { return fn(); } catch (e) { return { __err: e.message }; } };

(async () => {
  if (!(await core.ready())) { console.log('C# worker not available (build the DLL and install .NET runtime). State:', core._state()); process.exit(2); }

  // ---- fare vectors: every trip type, distances, times (incl. night), luggage, stops, round trips ----
  const times = ['2026-12-01T10:00:00+05:30', '2026-12-01T23:30:00+05:30', '2026-12-02T05:00:00+05:30', '2026-12-02T21:59:00+05:30'];
  const lugs = [undefined, { large: 1, small: 1 }, { large: 3, small: 3 }, { large: 2, medium: 2, small: 0 }];
  // city + outstation one way / round trip
  for (const dist of [3, 12, 40, 120, 199, 230, 420]) for (const t of times) for (const lug of lugs) for (const tt of ['oneway', 'roundtrip']) for (const days of (tt === 'roundtrip' ? [1, 2, 3] : [1])) for (const stops of [0, 1, 2]) {
    const p = { distanceKm: dist, durationMin: dist * 1.6 + 10, pickupAt: t, tripType: tt, days, luggage: lug, passengers: 2, stops, drop: { lat: 27.1767, lng: 78.0081 } };
    await same(`city/outstation d=${dist} ${tt} days=${days} stops=${stops} ${t.slice(11, 16)} lug=${JSON.stringify(lug)}`, 'calculateFare', tryJs(() => fareJs.calculateFare(p)), () => core.call('calculateFare', rc, p));
  }
  // fixed route (drop = Agra) at various distances around the tolerance
  for (const dist of [225, 230, 250, 265, 300]) for (const stops of [0, 1]) {
    const p = { distanceKm: dist, durationMin: 300, pickupAt: times[0], tripType: 'oneway', days: 1, stops, passengers: 1, drop: { lat: 27.1767, lng: 78.0081 } };
    await same(`fixed-route Agra d=${dist} stops=${stops}`, 'calculateFare', tryJs(() => fareJs.calculateFare(p)), () => core.call('calculateFare', rc, p));
  }
  // airport both directions, all terminals, slabs + beyond, night
  for (const dir of ['to', 'from']) for (const term of ['T1', 'T2', 'T3']) for (const dist of [10, 15, 30, 45, 60, 75]) for (const t of [times[0], times[1]]) {
    const p = { distanceKm: dist, durationMin: dist * 1.8, pickupAt: t, tripType: 'airport', airportTrip: { dir, terminal: term, flight: dir === 'from' ? 'AI101' : '' }, luggage: { large: 1, small: 1 }, passengers: 1 };
    await same(`airport ${dir} ${term} d=${dist} ${t.slice(11, 16)}`, 'calculateFare', tryJs(() => fareJs.calculateFare(p)), () => core.call('calculateFare', rc, p));
  }
  // hourly rental, each package, night + airport + extra luggage
  for (const pkg of rc.rentalPackages.map((x) => x.key)) for (const t of times) for (const air of [false, true]) for (const lug of lugs) {
    const p = { tripType: 'rental', rentalPackage: pkg, pickupAt: t, airport: air, luggage: lug, passengers: 3 };
    await same(`rental ${pkg} ${t.slice(11, 16)} air=${air} lug=${JSON.stringify(lug)}`, 'calculateFare', tryJs(() => fareJs.calculateFare(p)), () => core.call('calculateFare', rc, p));
  }
  // rental extras (post-trip)
  for (const pkg of rc.rentalPackages.map((x) => x.key)) for (const km of [0, 50, 90, 150]) for (const hrs of [1, 8, 8.1, 9.5, 12]) {
    const p = { rentalPackage: pkg, actualKm: km, actualHours: hrs };
    await same(`extras ${pkg} km=${km} h=${hrs}`, 'rentalExtras', tryJs(() => fareJs.rentalExtras(p)), () => core.call('rentalExtras', rc, p));
  }
  // error paths
  for (const p of [{ distanceKm: 0, pickupAt: times[0] }, { distanceKm: 10, luggage: { large: 9 }, pickupAt: times[0] }, { distanceKm: 10, passengers: 9, pickupAt: times[0] }, { tripType: 'rental', rentalPackage: 'nope' }, { tripType: 'airport', airportTrip: { terminal: 'ZZ' }, distanceKm: 10 }]) {
    await same(`error ${JSON.stringify(p).slice(0, 50)}`, 'calculateFare', tryJs(() => fareJs.calculateFare(p)), () => core.call('calculateFare', rc, p));
  }

  // ---- validation parity ----
  const ids = { aadhaar: ['234567890123', '2346 7890 1234', '123456789012', '2345', '999999999999'], pan: ['ABCDE1234F', 'abcde1234f', 'ABCZE1234F', 'AB1DE1234F', 'ABCDE1234'], dl: ['DL0420110012345', 'DL-04-2011-0012345', 'XX0420110012345', 'DL0421000012345'], voter: ['ABC1234567', 'AB1234567'], passport: ['K1234567', 'A0234567'] };
  for (const [type, vals] of Object.entries(ids)) for (const val of vals) {
    const js = V.validateId(type, val);
    await same(`validateId ${type} ${val}`, 'validateId', { ok: js.ok, normalized: js.normalized, ...(js.error ? { error: js.error } : {}) }, () => core.call('validateId', null, { type, value: val }));
    await same(`maskId ${type} ${val}`, 'maskId', V.maskId(type, V.validateId(type, val).normalized), () => core.call('maskId', null, { type, value: V.validateId(type, val).normalized }));
  }
  for (const ph of ['9876543210', '+91 98765 43210', '09876543210', '1234567890', '98765', '9123456780', '919234567801']) {
    await same(`normPhone ${ph}`, 'normPhone', V.normPhone(ph), () => core.call('normPhone', null, { value: ph }));
    await same(`validPhone ${ph}`, 'validPhone', V.validPhone(ph), () => core.call('validPhone', null, { value: ph }));
  }
  for (const em of ['a@b.com', 'bad', 'x@y', 'name.surname@sub.domain.co.in', ' spaced @x.com']) await same(`validEmail ${em}`, 'validEmail', V.validEmail(em), () => core.call('validEmail', null, { value: em }));
  for (const vn of ['up16tt9220', 'UP 16 TT 9220', 'dl-1c-ab-1234']) await same(`normVehicle ${vn}`, 'normVehicle', V.normVehicle(vn), () => core.call('normVehicle', null, { value: vn }));

  console.log(`\n${fails ? fails + ' / ' + n + ' MISMATCH' : 'ALL ' + n + ' PARITY CHECKS PASSED (JS === C#)'}`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
