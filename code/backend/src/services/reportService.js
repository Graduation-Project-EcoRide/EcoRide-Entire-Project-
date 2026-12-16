// Admin reports (UC-19, FR05): Revenue, Active Users, Completed Rides and Carbon Reduction. The queries are in db/reportRepo.js and the carbon arithmetic
// in services/carbon.js; this service turns a Jordan date range into the UTC range they use and shapes the answers. `noData` is true when the range
// has nothing in it (UC-19 4a), so the app can say "no data" instead of showing zeros as a result.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { ammanDayRange } = require('../lib/time');
const { fromCents } = require('../db/money');
const reportRepo = require('../db/reportRepo');
const settingRepo = require('../db/settingRepo');
const { carbonReport } = require('./carbon');
const { subtractMonths } = require('../jobs/util');

const CARBON_ROWS = 100;

// from and to are Jordan dates 'YYYY-MM-DD'. The range runs from the start of `from` to the end of `to` (the whole last day is included).
// Returns { from, to, startUtc, endUtc } or throws 422 INVALID_RANGE.
function rangeOf({ from, to }) {
  if (from > to) throw new AppError('INVALID_RANGE', 'The start date must not be after the end date.', { from, to });
  return { from, to, startUtc: ammanDayRange(from).startUtc, endUtc: ammanDayRange(to).endUtc };
}

async function revenue(deps, query) {
  const { from, to, startUtc, endUtc } = rangeOf(query);
  const r = await reportRepo.revenue(deps.pool, startUtc, endUtc);
  return {
    from, to, revenue: fromCents(r.revenueCents), gross: fromCents(r.grossCents), reversed: fromCents(r.reversedCents),
    ridesCharged: r.ridesCharged, reversals: r.reversals, noData: r.ridesCharged === 0 && r.reversals === 0,
  };
}

// The users who completed a ride (as passenger or driver) in the 12 months before the end of the range (O2).
async function activeUsers(deps, query) {
  const { from, to, endUtc } = rangeOf(query);
  const active = await reportRepo.activeUsers(deps.pool, endUtc);
  return { from, to, windowStart: iso(subtractMonths(endUtc, 12)), windowEnd: iso(endUtc), activeUsers: active, noData: active === 0 };
}

async function completedRides(deps, query) {
  const { from, to, startUtc, endUtc } = rangeOf(query);
  const r = await reportRepo.completedRides(deps.pool, startUtc, endUtc);
  return { from, to, total: r.total, byVehicleType: r.byVehicleType, noData: r.total === 0 };
}

// The emission factors are the ones in force when the report runs (FR05). `rides` has the first 100 rides of the range; `totals` is for all of them.
async function carbon(deps, query) {
  const { from, to, startUtc, endUtc } = rangeOf(query);
  const [report, settings] = await Promise.all([carbonReport(deps.pool, startUtc, endUtc), settingRepo.getAll(deps.pool)]);
  return {
    from, to,
    factors: { ef_petrol: settings.ef_petrol, ef_hybrid: settings.ef_hybrid, ef_electric: settings.ef_electric },
    totals: report.totals, rides: report.rides.slice(0, CARBON_ROWS), noData: report.rides.length === 0,
  };
}

module.exports = { revenue, activeUsers, completedRides, carbon, rangeOf, CARBON_ROWS };
