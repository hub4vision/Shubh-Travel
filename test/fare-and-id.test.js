const test = require('node:test');
const assert = require('node:assert');
process.env.TZ = 'Asia/Kolkata';
const { calculateFare } = require('../server/fare');
const V = require('../server/validate');

const day = '2026-12-01T10:00:00';
const night = '2026-12-01T23:30:00';

test('city trip: base + km + time, GST included in the price', () => {
  const f = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day });
  // 100 + 18*13 + 50*1.5 = 409 incl. GST → taxable 409/1.05 = 389.52, GST 19.48
  assert.equal(f.total, 409);
  assert.equal(f.gstIncluded, true);
  assert.equal(f.subtotal, 389.52);
  assert.equal(f.gst, 19.48);
  assert.equal(f.outstation, false);
});

test('minimum fare applies on short trips', () => {
  const f = calculateFare({ distanceKm: 3, durationMin: 10, pickupAt: day });
  assert.equal(f.total, 350);
});

test('flat night charge and airport charge', () => {
  const f = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: night, airport: true });
  assert.equal(f.lines.find((l) => l.label === 'Night charge').amount, 250);
  assert.equal(f.total, 409 + 250 + 150);
});

test('outstation one-way: per-km + driver allowance per started 12 h of driving', () => {
  let f = calculateFare({ distanceKm: 230, durationMin: 240, pickupAt: day });
  assert.equal(f.outstation, true);
  assert.equal(f.total, 230 * 11 + 300);
  f = calculateFare({ distanceKm: 820, durationMin: 14 * 60, pickupAt: day }); // Varanasi-type long drive
  assert.equal(f.total, 820 * 11 + 600);
});

test('round trip enforces minimum km per day', () => {
  const f = calculateFare({ distanceKm: 60, durationMin: 90, pickupAt: day, tripType: 'roundtrip', days: 2 });
  assert.equal(f.total, 500 * 11 + 600);
});

test('popular route: card price holds unless the route is >15% longer', () => {
  const shimla = calculateFare({ distanceKm: 382, durationMin: 8 * 60, pickupAt: day, drop: { lat: 31.1, lng: 77.17 } });
  assert.equal(shimla.total, 4199);
  const manali = { lat: 32.25, lng: 77.18 };
  let f = calculateFare({ distanceKm: 540, durationMin: 11 * 60, pickupAt: day, drop: manali });
  assert.equal(f.total, 6999);
  assert.equal(f.fixedRoute, 'manali');
  f = calculateFare({ distanceKm: 700, durationMin: 13 * 60, pickupAt: day, drop: manali }); // much longer actual route
  assert.equal(f.total, 700 * 11 + 600);
  f = calculateFare({ distanceKm: 540, durationMin: 11 * 60, pickupAt: day, drop: manali, tripType: 'roundtrip', days: 3 });
  assert.equal(f.fixedRoute, undefined);
});

test('luggage over allowance is charged, over capacity rejected', () => {
  const f = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day, luggage: { large: 3, small: 3 } });
  assert.equal(f.lines.find((l) => l.label === 'Extra luggage').amount, 100);
  assert.throws(() => calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day, luggage: { large: 5 } }));
});

test('passenger limit', () => {
  assert.throws(() => calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day, passengers: 5 }));
});

test('ID validation', () => {
  assert.equal(V.validateId('aadhaar', '2345 6789 0124').ok, V.verhoeff('234567890124'));
  assert.equal(V.validateId('aadhaar', '1234 5678 9012').ok, false);
  assert.equal(V.validateId('pan', 'ABCPE1234F').ok, true);
  assert.equal(V.validateId('pan', 'ABCDE12345').ok, false);
  assert.equal(V.validateId('dl', 'DL-0420110012345').ok, true);
  assert.equal(V.validateId('dl', 'XX-0420110012345').ok, false);
  assert.equal(V.validateId('voter', 'ABC1234567').ok, true);
  assert.equal(V.validateId('passport', 'K1234567').ok, true);
  assert.equal(V.maskId('aadhaar', '234567890124'), 'XXXX XXXX 0124');
});

test('verhoeff known-valid number', () => {
  // 236 → check digit 3 (classic Verhoeff example 2363)
  assert.equal(V.verhoeff('2363'), true);
  assert.equal(V.verhoeff('2364'), false);
});

test('phone & email', () => {
  assert.ok(V.validPhone('+91 98765 43210'));
  assert.ok(!V.validPhone('12345'));
  assert.equal(V.normPhone('+91-9876543210'), '9876543210');
  assert.ok(V.validEmail('a.b@example.com'));
  assert.ok(!V.validEmail('a@b'));
});

test('mobile numbers: +91/0 prefixes stripped, numbers starting with 91 stay valid', () => {
  const V = require('../server/validate');
  for (const p of ['9123456780', '+91 91234 56780', '919123456780', '09123456780', '98765-43210']) assert.ok(V.validPhone(p), p);
  for (const p of ['5123456789', '91234', '']) assert.ok(!V.validPhone(p), p);
  assert.equal(V.normPhone('+91 91234 56780'), '9123456780');
});

test('hourly rental: package price, night allowance, extra km/hours with grace', () => {
  const { calculateFare, rentalExtras } = require('../server/fare');
  const day = calculateFare({ tripType: 'rental', rentalPackage: '8h80', pickupAt: '2026-12-05T10:00:00+05:30' });
  assert.equal(day.lines.length, 1); assert.equal(day.total, 2199); assert.equal(day.gstIncluded, true);
  const eve = calculateFare({ tripType: 'rental', rentalPackage: '4h40', pickupAt: '2026-12-05T19:30:00+05:30' });
  assert.ok(eve.lines.some((l) => l.label === 'Driver night allowance' && l.amount === 300));
  assert.throws(() => calculateFare({ tripType: 'rental', rentalPackage: 'nope', pickupAt: '2026-12-05T10:00:00+05:30' }));
  assert.equal(rentalExtras({ rentalPackage: '8h80', actualKm: 80, actualHours: 8.25 }).total, 0);   // within 15 min grace
  const ex = rentalExtras({ rentalPackage: '8h80', actualKm: 96.4, actualHours: 9.3 });
  assert.equal(ex.extraKm, 17); assert.equal(ex.extraHours, 2); assert.equal(ex.total, 588); assert.equal(ex.linesTotal, 588);
});

test('airport transfer: fixed price by distance band, night charge, terminal required', () => {
  const { calculateFare } = require('../server/fare');
  const day = '2026-12-05T10:00:00+05:30';
  let f = calculateFare({ tripType: 'airport', airportTrip: { dir: 'to', terminal: 'T3' }, distanceKm: 28, durationMin: 50, pickupAt: day });
  assert.equal(f.total, 849); assert.equal(f.airport.terminal, 'T3'); assert.equal(f.airport.freeWaitMin, 15);
  f = calculateFare({ tripType: 'airport', airportTrip: { dir: 'from', terminal: 'T1', flight: 'AI101' }, distanceKm: 70.4, durationMin: 100, pickupAt: '2026-12-05T23:30:00+05:30' });
  assert.equal(f.total, 1449 + 11 * 14 + 250); assert.equal(f.airport.freeWaitMin, 45); assert.equal(f.airport.flight, 'AI101');
  assert.throws(() => calculateFare({ tripType: 'airport', airportTrip: { dir: 'to', terminal: 'T9' }, distanceKm: 20, pickupAt: day }));
});

test('stops: route km through stops + stop charge; fixed route price not used with stops', () => {
  const { calculateFare } = require('../server/fare');
  const day = '2026-12-05T10:00:00+05:30';
  const direct = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day });
  const two = calculateFare({ distanceKm: 26, durationMin: 70, pickupAt: day, stops: 2 });
  assert.equal(two.stops, 2);
  assert.equal(two.lines.find((l) => /Stops/.test(l.label)).amount, 200);
  assert.equal(two.total, 100 + 24 * 13 + 70 * 1.5 + 200);
  assert.ok(two.total > direct.total);
  const manali = { lat: 32.25, lng: 77.18 };
  const fixed = calculateFare({ distanceKm: 540, durationMin: 11 * 60, pickupAt: day, drop: manali });
  const viaStop = calculateFare({ distanceKm: 560, durationMin: 12 * 60, pickupAt: day, drop: manali, stops: 1 });
  assert.equal(fixed.fixedRoute, 'manali');
  assert.equal(viaStop.total, 6999 + 100);                       // never below the fixed price, plus the stop
  const longVia = calculateFare({ distanceKm: 700, durationMin: 13 * 60, pickupAt: day, drop: manali, stops: 1 });
  assert.equal(longVia.total, 700 * 11 + 600 + 100);             // per-km when that is higher
});
