// Ride search for a passenger (FR07, FR21): spatial prefilter in MySQL, exact check with Turf, then the fare range.
const searchRepo = require('../db/searchRepo');
const { parseLineWkt } = require('../db/geo');
const { matchRoute, fareRange } = require('./matching');
const settingRepo = require('../db/settingRepo');

async function radiusOf(conn, radiusM) {
  return radiusM || Math.round(Number(await settingRepo.get(conn, 'match_radius_km')) * 1000);
}

// Keeps only the candidates whose route really passes within radiusM of both points, in the right order, and adds the match
// details and the fare range (cents) for the passenger's own segment. Sorted by departure time.
function exactMatches(candidates, pickup, dropoff, radiusM) {
  const out = [];
  for (const c of candidates) {
    const m = matchRoute(parseLineWkt(c.route_wkt), pickup, dropoff, radiusM);
    if (!m.matched) continue;
    const { route_wkt, ...ride } = c;
    out.push({ ...ride, match: m, fare: fareRange(m.segmentKm, ride.rate_per_km, ride.seats_total) });
  }
  return out;
}

// Returns { rides, alternativeTimes }. alternativeTimes is filled only when nothing matched on the requested day.
async function searchRides(conn, { pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId = null, radiusM }) {
  const radius = await radiusOf(conn, radiusM);
  const candidates = await searchRepo.findCandidates(conn, { pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId, radiusM: radius });
  const rides = exactMatches(candidates, pickup, dropoff, radius);
  let alternativeTimes = [];
  if (rides.length === 0) {
    const later = await searchRepo.findAlternativeTimes(conn, { pickup, dropoff, now, excludeDriverId, radiusM: radius, limit: 25 });
    alternativeTimes = exactMatches(later, pickup, dropoff, radius).slice(0, 5);
  }
  return { rides, alternativeTimes };
}

module.exports = { searchRides, exactMatches };
