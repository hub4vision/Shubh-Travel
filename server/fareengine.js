// Fare engine access point. When USE_CORE=1 and the compiled C# worker is up, the pricing rules run
// from the DLL (csharp/build/ShubhTravel.Core.dll); otherwise the JavaScript engine (server/fare.js) runs.
// Both are kept byte-for-byte identical by csharp/parity.js (1697 checks).
const fareJs = require('./fare');
const { rateCard } = require('./config');
const core = require('./corebridge');

async function run(fn, p) {
  if (core.enabled()) {
    try { return await core.call(fn, rateCard[p.car || 'dzire'], p); }
    catch (e) {
      if (process.env.CORE_STRICT === '1') throw e;          // tests/parity: never silently fall back
      console.error(`[core] ${fn} fell back to JS:`, e.message);
    }
  }
  return fn === 'rentalExtras' ? fareJs.rentalExtras(p) : fareJs.calculateFare(p);
}

module.exports = {
  calc: (p) => run('calculateFare', p),
  extras: (p) => run('rentalExtras', p),
  isNight: fareJs.isNight,
};
