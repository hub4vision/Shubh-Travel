const { rateCard } = require('./config');

const r2 = (n) => Math.round(n * 100) / 100;

function isNight(date, rc) {
  const h = date.getHours();
  return rc.nightStartHour > rc.nightEndHour
    ? h >= rc.nightStartHour || h < rc.nightEndHour
    : h >= rc.nightStartHour && h < rc.nightEndHour;
}

/**
 * Calculate fare for a trip.
 * @param {object} p
 * @param {number} p.distanceKm   one-way road distance
 * @param {number} p.durationMin  one-way drive time
 * @param {string} p.pickupAt     ISO datetime of pickup (local time)
 * @param {'oneway'|'roundtrip'} [p.tripType]
 * @param {number} [p.days]       days for round trips (>=1)
 * @param {boolean} [p.airport]   pickup or drop is an airport
 * @param {object} [p.luggage]    { large, medium, small }
 * @param {number} [p.passengers]
 * @param {string} [p.car]
 */
const rentalPackage = (rc, key) => rc.rentalPackages.find((x) => x.key === key);

// Does the period [start, start+hours] touch the night window (22:00–06:00)? Checked every 15 min.
function touchesNight(start, hours, rc) {
  for (let t = 0; t <= hours * 60; t += 15) if (isNight(new Date(start.getTime() + t * 60000), rc)) return true;
  return false;
}

function luggageCheck(p, rc, warnings) {
  const lug = { large: 0, medium: 0, small: 0, ...(p.luggage || {}) };
  const extraBig = Math.max(0, Number(lug.large) + Number(lug.medium) - rc.luggage.large);
  const extraSmall = Math.max(0, Number(lug.small) - rc.luggage.small);
  if (extraBig > 2) throw new Error('Luggage exceeds boot + carrier capacity of a Dzire (max 4 large/medium bags)');
  const extraBags = extraBig + extraSmall;
  if (extraBags) warnings.push(`${extraBags} bag(s) above free allowance – roof carrier will be arranged`);
  return extraBags;
}

function finish(rc, base, lines, subtotal, warnings, notes) {
  subtotal = r2(subtotal);
  const gst = r2(subtotal * rc.gstPct / 100);
  const total = Math.round(subtotal + gst);
  return { ...base, lines, subtotal, gstPct: rc.gstPct, gst, roundOff: r2(total - subtotal - gst), total, warnings, notes };
}

// Hourly / daily rental: fixed package price; extra km and hours are billed after the trip (rentalExtras).
function rentalFare(p, rc, car) {
  const pkg = rentalPackage(rc, p.rentalPackage);
  if (!pkg) throw new Error('Choose a rental package');
  const passengers = Number(p.passengers || 1);
  if (passengers > rc.seats) throw new Error(`${rc.name} seats max ${rc.seats} passengers`);
  const pickup = p.pickupAt ? new Date(p.pickupAt) : new Date();
  if (isNaN(pickup)) throw new Error('Invalid pickup date/time');
  const warnings = [], lines = [];
  let subtotal = 0;
  const add = (label, amount, note) => { amount = r2(amount); if (amount) { lines.push({ label, amount, note }); subtotal += amount; } };
  const extraBags = luggageCheck(p, rc, warnings);
  add(`Rental package – ${pkg.label}`, pkg.price, `car + driver, up to ${pkg.km} km and ${pkg.hours} hours`);
  if (touchesNight(pickup, pkg.hours, rc)) add('Driver night allowance', rc.rentalNightAllowance, `rental runs into ${rc.nightStartHour}:00–0${rc.nightEndHour}:00`);
  if (p.airport) add('Airport entry / parking', rc.airportCharge);
  if (extraBags) add('Extra luggage', extraBags * rc.extraLuggagePerBag, `${extraBags} bag(s) × ₹${rc.extraLuggagePerBag}`);
  return finish(rc, { car, carName: rc.name, tripType: 'rental', rentalPackage: pkg.key, packageLabel: pkg.label, packageKm: pkg.km, packageHours: pkg.hours,
    days: 1, outstation: false, distanceKm: pkg.km, totalKm: pkg.km, durationMin: pkg.hours * 60 }, lines, subtotal, warnings, [
    `Extra km ₹${rc.rentalExtraKm}/km beyond ${pkg.km} km; extra time ₹${rc.rentalExtraHour} per started hour beyond ${pkg.hours} hours (${rc.rentalGraceMin} min grace). Billed after the trip.`,
    'Local use within Delhi NCR. Tolls, state permit/entry tax and parking (other than airport) are paid at actuals.',
  ]);
}

// Extra charges for a finished rental, from the actual km driven and hours used.
function rentalExtras({ rentalPackage: key, actualKm, actualHours, car = 'dzire' }) {
  const rc = rateCard[car];
  const pkg = rentalPackage(rc, key);
  if (!pkg) throw new Error('Not a rental booking');
  const km = Math.max(0, Number(actualKm) || 0), hrs = Math.max(0, Number(actualHours) || 0);
  const extraKm = Math.max(0, Math.ceil(km - pkg.km));
  const overMin = hrs * 60 - pkg.hours * 60;
  const extraHours = overMin > rc.rentalGraceMin ? Math.ceil(overMin / 60) : 0;
  const lines = [];
  let subtotal = 0;
  if (extraKm) { lines.push({ label: 'Extra km', amount: r2(extraKm * rc.rentalExtraKm), note: `${extraKm} km × ₹${rc.rentalExtraKm} (${r2(km)} km driven, ${pkg.km} km included)` }); subtotal += extraKm * rc.rentalExtraKm; }
  if (extraHours) { lines.push({ label: 'Extra hours', amount: r2(extraHours * rc.rentalExtraHour), note: `${extraHours} h × ₹${rc.rentalExtraHour} (${r2(hrs)} h used, ${pkg.hours} h included)` }); subtotal += extraHours * rc.rentalExtraHour; }
  return finish(rc, { actualKm: r2(km), actualHours: r2(hrs), extraKm, extraHours }, lines, subtotal, [], []);
}

function calculateFare(p) {
  const car = p.car || 'dzire';
  const rc = rateCard[car];
  if (!rc) throw new Error('Unknown car type');
  if (p.tripType === 'rental') return rentalFare(p, rc, car);
  const distanceKm = Number(p.distanceKm);
  const durationMin = Number(p.durationMin) || 0;
  if (!(distanceKm > 0)) throw new Error('Distance must be greater than 0');
  const tripType = p.tripType === 'roundtrip' ? 'roundtrip' : 'oneway';
  const days = Math.max(1, Math.floor(Number(p.days) || 1));
  const passengers = Number(p.passengers || 1);
  const warnings = [];
  if (passengers > rc.seats) throw new Error(`${rc.name} seats max ${rc.seats} passengers`);

  const lug = { large: 0, medium: 0, small: 0, ...(p.luggage || {}) };
  const bigBags = Number(lug.large) + Number(lug.medium);
  const smallBags = Number(lug.small);
  const extraBig = Math.max(0, bigBags - rc.luggage.large);
  const extraSmall = Math.max(0, smallBags - rc.luggage.small);
  if (extraBig > 2) throw new Error('Luggage exceeds boot + carrier capacity of a Dzire (max 4 large/medium bags)');
  const extraBags = extraBig + extraSmall;
  if (extraBags) warnings.push(`${extraBags} bag(s) above free allowance – roof carrier will be arranged`);

  const pickup = p.pickupAt ? new Date(p.pickupAt) : new Date();
  if (isNaN(pickup)) throw new Error('Invalid pickup date/time');

  const totalKm = tripType === 'roundtrip' ? distanceKm * rc.roundTripFactor : distanceKm;
  const outstation = tripType === 'roundtrip' || distanceKm > rc.outstationThresholdKm;
  const lines = [];
  let subtotal = 0;
  const add = (label, amount, note) => { amount = r2(amount); if (amount) { lines.push({ label, amount, note }); subtotal += amount; } };

  if (outstation) {
    const billableKm = tripType === 'roundtrip' ? Math.max(totalKm, rc.outstationMinKm * days) : totalKm;
    add('Distance charge', billableKm * rc.outstationPerKm, `${r2(billableKm)} km × ₹${rc.outstationPerKm}/km${billableKm > totalKm ? ` (min ${rc.outstationMinKm} km/day)` : ''}`);
    add('Driver allowance', rc.driverAllowancePerDay * days, `${days} day(s) × ₹${rc.driverAllowancePerDay}`);
  } else {
    add('Base fare', rc.baseFare, `includes first ${rc.includedKm} km`);
    const extraKm = Math.max(0, totalKm - rc.includedKm);
    add('Distance charge', extraKm * rc.perKm, `${r2(extraKm)} km × ₹${rc.perKm}/km`);
    add('Ride time charge', durationMin * rc.perMinute, `${Math.round(durationMin)} min × ₹${rc.perMinute}/min`);
    if (subtotal < rc.minFare) add('Minimum fare adjustment', rc.minFare - subtotal, `minimum fare ₹${rc.minFare}`);
  }
  if (isNight(pickup, rc)) add('Night surcharge', subtotal * rc.nightSurchargePct / 100, `${rc.nightSurchargePct}% for ${rc.nightStartHour}:00–0${rc.nightEndHour}:00 pickup`);
  if (p.airport) add('Airport entry / parking', rc.airportCharge);
  if (extraBags) add('Extra luggage', extraBags * rc.extraLuggagePerBag, `${extraBags} bag(s) × ₹${rc.extraLuggagePerBag}`);

  subtotal = r2(subtotal);
  const gst = r2(subtotal * rc.gstPct / 100);
  const total = Math.round(subtotal + gst);
  return {
    car, carName: rc.name, tripType, days, outstation,
    distanceKm: r2(distanceKm), totalKm: r2(totalKm), durationMin: Math.round(durationMin),
    lines, subtotal, gstPct: rc.gstPct, gst, roundOff: r2(total - subtotal - gst), total,
    warnings,
    notes: ['Tolls, state permit/entry tax and parking (other than airport) are paid at actuals.',
      `Free waiting ${rc.waitingFreeMin} min, then ₹${rc.waitingPerMin}/min.`],
  };
}

module.exports = { calculateFare, rentalExtras, isNight };
