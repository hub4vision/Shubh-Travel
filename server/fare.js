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
function calculateFare(p) {
  const car = p.car || 'dzire';
  const rc = rateCard[car];
  if (!rc) throw new Error('Unknown car type');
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

module.exports = { calculateFare, isNight };
