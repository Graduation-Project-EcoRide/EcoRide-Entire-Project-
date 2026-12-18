// Fare calculation (FR21, FR16): pure functions, no database. Money is integer cents. Kilometres are exact hundredths.
//
// Each rider rides one segment of the route. The route is split at every point where any rider gets on or off. The cost of each
// leg (km x rate per km) is shared equally by the riders on board in that leg PLUS the driver. A rider's fare is the sum of their
// shares, rounded to the nearest 0.05 (halves up), never below 0.05 (F56), and capped at the most the passenger could be quoted for
// their planned distance (itself never below 0.05).
const { roundRatioToStep } = require('../db/money');
const { fareRange, toMills } = require('./matching');
const { FARE_ROUNDING_CENTS, DEPOSIT_JOD, MIN_FARE_CENTS } = require('../config/rules');
const { toCents } = require('../db/money');

const centi = km => Math.round(Number(km) * 100); // km -> hundredths of a km, exact for 2-decimal values
const present = v => v !== null && v !== undefined;

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
const lcm = (a, b) => (a / gcd(a, b)) * b;

// The segment a rider is charged for, in hundredths of a km from the start of the route.
//  - Both readings present: pickup to dropoff as recorded.
//  - Either missing (GPS gap, FR21 exception 1; owner decision O5): the length is plannedKm. The start is the pickup reading,
//    else (dropoff reading - plannedKm, never below 0), else 0. The recorded values themselves are never changed by this.
function segmentOf(r) {
  const planned = centi(r.plannedKm);
  if (!(planned > 0)) throw new RangeError(`plannedKm must be positive (booking ${r.bookingId})`);
  if (present(r.kmAtPickup) && present(r.kmAtDropoff)) {
    const from = centi(r.kmAtPickup), to = centi(r.kmAtDropoff);
    if (to < from) throw new RangeError(`kmAtDropoff is before kmAtPickup (booking ${r.bookingId})`);
    return { from, to, fallback: false };
  }
  const from = present(r.kmAtPickup) ? centi(r.kmAtPickup) : present(r.kmAtDropoff) ? Math.max(0, centi(r.kmAtDropoff) - planned) : 0;
  return { from, to: from + planned, fallback: true };
}

// riders: [{ bookingId, kmAtPickup, kmAtDropoff, plannedKm }]. Returns [{ bookingId, fareCents, fallback }] in the same order.
function computeFares({ ratePerKm, seatsTotal, riders }) {
  if (!Array.isArray(riders)) throw new TypeError('riders must be an array');
  if (riders.length === 0) return [];
  const mills = toMills(ratePerKm);
  const segs = riders.map(segmentOf);
  const bounds = [...new Set(segs.flatMap(s => [s.from, s.to]))].sort((a, b) => a - b);
  let L = 1;
  for (let n = 2; n <= riders.length + 1; n++) L = lcm(L, n); // common denominator for every possible number of sharers
  return riders.map((r, i) => {
    let num = 0; // in 1/100000 JOD, times L
    for (let k = 0; k < bounds.length - 1; k++) {
      const a = bounds[k], z = bounds[k + 1];
      if (!(segs[i].from <= a && segs[i].to >= z)) continue;
      const onBoard = segs.filter(s => s.from <= a && s.to >= z).length;
      num += (z - a) * mills * (L / (onBoard + 1));
    }
    const rounded = Math.max(roundRatioToStep(num, L * 1000, FARE_ROUNDING_CENTS), MIN_FARE_CENTS); // 1/100000 JOD -> cents is / 1000
    const cap = fareRange(Number(r.plannedKm), ratePerKm, seatsTotal).max;
    return { bookingId: r.bookingId, fareCents: Math.min(rounded, cap), fallback: segs[i].fallback };
  });
}

// How much of the 1.00 deposit a passenger effectively gets back after paying the fare (FR21 example: fare 0.35 -> 0.65 back).
function depositBackCents(fareCents) {
  return Math.max(toCents(DEPOSIT_JOD) - fareCents, 0);
}

module.exports = { computeFares, depositBackCents, segmentOf };
