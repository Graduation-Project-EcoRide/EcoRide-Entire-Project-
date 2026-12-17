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

// F55: the order of the wider search. A ride whose route passes near the pickup comes first, then one near the dropoff, then the rest
// ("route": the closest routes, by the walk at both ends). Inside a tier: the shorter walk first, then the earlier departure.
const TIER_ORDER = { pickup: 0, dropoff: 1, route: 2 };
const NEARBY_LIMIT = 20;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// The rides that do not match exactly but could still carry the passenger: the route goes the passenger's way (the point nearest the
// pickup comes before the one nearest the dropoff) and the passenger meets it at `meetPickup` and leaves it at `meetDropoff`, the
// points of the route nearest to their own. A request made at those points passes the booking's route check. Exact matches and rides
// going the other way are left out.
function nearbyMatches(candidates, pickup, dropoff, radiusM) {
  const out = [];
  for (const c of candidates) {
    const m = matchRoute(parseLineWkt(c.route_wkt), pickup, dropoff, radiusM);
    if (m.matched || !(m.pickupAlongKm < m.dropoffAlongKm)) continue;
    const tier = m.pickupDistanceM <= radiusM ? 'pickup' : m.dropoffDistanceM <= radiusM ? 'dropoff' : 'route';
    const { route_wkt, ...ride } = c;
    out.push({ ...ride, match: m, tier, fare: fareRange(m.segmentKm, ride.rate_per_km, ride.seats_total) });
  }
  const walk = r => (r.tier === 'pickup' ? r.match.pickupDistanceM : r.tier === 'dropoff' ? r.match.dropoffDistanceM : r.match.pickupDistanceM + r.match.dropoffDistanceM);
  return out.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || walk(a) - walk(b) || a.departure_at - b.departure_at || a.id - b.id);
}

// Returns { rides, alternativeTimes, nearby }. When nothing matched on the requested day: alternativeTimes are the exact matches of the
// next 7 days, and nearby (F55) the closest rides of that day going the passenger's way; when the day has none, of the next 7 days.
async function searchRides(conn, { pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId = null, radiusM }) {
  const radius = await radiusOf(conn, radiusM);
  const candidates = await searchRepo.findCandidates(conn, { pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId, radiusM: radius });
  const rides = exactMatches(candidates, pickup, dropoff, radius);
  let alternativeTimes = [];
  let nearby = [];
  if (rides.length === 0) {
    const later = await searchRepo.findAlternativeTimes(conn, { pickup, dropoff, now, excludeDriverId, radiusM: radius, limit: 25 });
    alternativeTimes = exactMatches(later, pickup, dropoff, radius).slice(0, 5);
    const sameDay = await searchRepo.findOpenRides(conn, { dayStartUtc, dayEndUtc, now, excludeDriverId });
    nearby = nearbyMatches(sameDay, pickup, dropoff, radius);
    if (nearby.length === 0) {
      const week = await searchRepo.findOpenRides(conn, { dayStartUtc: now, dayEndUtc: new Date(now.getTime() + WEEK_MS), now, excludeDriverId });
      nearby = nearbyMatches(week, pickup, dropoff, radius);
    }
    nearby = nearby.slice(0, NEARBY_LIMIT);
  }
  return { rides, alternativeTimes, nearby };
}


module.exports = { searchRides, exactMatches, nearbyMatches };
