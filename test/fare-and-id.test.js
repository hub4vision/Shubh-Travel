const test = require('node:test');
const assert = require('node:assert');
process.env.TZ = 'Asia/Kolkata';
const { calculateFare } = require('../server/fare');
const V = require('../server/validate');

const day = '2026-12-01T10:00:00';
const night = '2026-12-01T23:30:00';

test('city trip: base + km + time + GST', () => {
  const f = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: day });
  // 100 + 18*13 + 50*1.5 = 100 + 234 + 75 = 409; GST 5% = 20.45 → 429
  assert.equal(f.subtotal, 409);
  assert.equal(f.gst, 20.45);
  assert.equal(f.total, 429);
  assert.equal(f.outstation, false);
});

test('minimum fare applies on short trips', () => {
  const f = calculateFare({ distanceKm: 3, durationMin: 10, pickupAt: day });
  assert.equal(f.subtotal, 350);
});

test('night surcharge and airport charge', () => {
  const f = calculateFare({ distanceKm: 20, durationMin: 50, pickupAt: night, airport: true });
  // 409 * 1.25 = 511.25 + 150 = 661.25
  assert.equal(f.subtotal, 661.25);
});

test('outstation one-way uses outstation per-km + driver allowance', () => {
  const f = calculateFare({ distanceKm: 230, durationMin: 240, pickupAt: day });
  assert.equal(f.outstation, true);
  assert.equal(f.subtotal, 230 * 11 + 300);
});

test('round trip enforces minimum km per day', () => {
  const f = calculateFare({ distanceKm: 60, durationMin: 90, pickupAt: day, tripType: 'roundtrip', days: 2 });
  assert.equal(f.subtotal, 500 * 11 + 600);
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
  assert.equal(day.lines.length, 1); assert.equal(day.subtotal, 1900); assert.equal(day.total, 1995);
  const eve = calculateFare({ tripType: 'rental', rentalPackage: '4h40', pickupAt: '2026-12-05T19:30:00+05:30' });
  assert.ok(eve.lines.some((l) => l.label === 'Driver night allowance' && l.amount === 250));
  assert.throws(() => calculateFare({ tripType: 'rental', rentalPackage: 'nope', pickupAt: '2026-12-05T10:00:00+05:30' }));
  assert.equal(rentalExtras({ rentalPackage: '8h80', actualKm: 80, actualHours: 8.25 }).total, 0);   // within 15 min grace
  const ex = rentalExtras({ rentalPackage: '8h80', actualKm: 96.4, actualHours: 9.3 });
  assert.equal(ex.extraKm, 17); assert.equal(ex.extraHours, 2); assert.equal(ex.subtotal, 521); assert.equal(ex.total, 547);
});
