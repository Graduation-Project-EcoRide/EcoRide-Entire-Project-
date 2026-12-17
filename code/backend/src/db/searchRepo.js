// Ride search, first step: a MySQL spatial prefilter (FR07). It uses the bounding-box index on the route, so it can return rides
// that are close in a straight line but not really a match (wrong direction, too far from the road). services/search.js runs the
// exact Turf check on these candidates.
const { GEO_IN, boxAround, pointWkt } = require('./geo');
const settingRepo = require('./settingRepo');
const { SEARCH_MIN_LEAD_MIN } = require('../config/rules');

const SELECT_AND_FROM = `
  SELECT r.id, r.departure_at, r.seats_total, r.seats_available, r.rate_per_km, r.vehicle_type, r.est_duration_min, r.start_address, r.end_address,
         ST_AsText(r.route, 'axis-order=long-lat') AS route_wkt,
         dp.vehicle_model, dp.vehicle_color, u.id AS driver_id, u.full_name, u.photo_path
  FROM ride r
  JOIN driver_profile dp ON dp.user_id = r.driver_id
  JOIN \`user\` u ON u.id = r.driver_id`;

// Only available rides that leave at least 60 minutes from now, inside the time window, not the searcher's own, whose route box
// meets a box around the pickup and a box around the dropoff.
const CANDIDATES_SQL = `${SELECT_AND_FROM}
  WHERE r.status = 'available'
    AND r.departure_at >= DATE_ADD(?, INTERVAL ${SEARCH_MIN_LEAD_MIN} MINUTE)
    AND r.departure_at >= ? AND r.departure_at < ?
    AND (? IS NULL OR r.driver_id <> ?)
    AND MBRIntersects(r.route, ${GEO_IN})
    AND MBRIntersects(r.route, ${GEO_IN})
  ORDER BY r.departure_at, r.id`;

async function radiusOf(conn, radiusM) {
  if (radiusM) return radiusM;
  return Math.round(Number(await settingRepo.get(conn, 'match_radius_km')) * 1000); // match_radius_km setting
}

// pickup and dropoff are [lng, lat]. dayStartUtc/dayEndUtc bound departure_at; now is the current time (Date).
// radiusM defaults to the match_radius_km setting.
async function findCandidates(conn, { pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId = null, radiusM }) {
  const radius = await radiusOf(conn, radiusM);
  const [rows] = await conn.query(CANDIDATES_SQL, [
    now, dayStartUtc, dayEndUtc, excludeDriverId, excludeDriverId, boxAround(pickup, radius), boxAround(dropoff, radius)]);
  return rows;
}

// FR07 exception 2: nothing on that day, so offer the next departures instead. Same query over the next 7 days, no day filter,
// at most `limit` (5) rides, earliest first.
async function findAlternativeTimes(conn, { pickup, dropoff, now, excludeDriverId = null, radiusM, days = 7, limit = 5 }) {
  const rows = await findCandidates(conn, { pickup, dropoff, dayStartUtc: now, dayEndUtc: new Date(now.getTime() + days * 24 * 60 * 60 * 1000), now, excludeDriverId, radiusM });
  return rows.slice(0, limit);
}

// F55: every bookable ride in the window, wherever its route goes (no spatial box): the pool of the wider search when nothing matches
// exactly. Same rules as the candidates (available, 60 minutes ahead, not the searcher's own), soonest first, at most `limit`.
const OPEN_RIDES_SQL = `${SELECT_AND_FROM}
  WHERE r.status = 'available'
    AND r.departure_at >= DATE_ADD(?, INTERVAL ${SEARCH_MIN_LEAD_MIN} MINUTE)
    AND r.departure_at >= ? AND r.departure_at < ?
    AND (? IS NULL OR r.driver_id <> ?)
  ORDER BY r.departure_at, r.id
  LIMIT ?`;

async function findOpenRides(conn, { dayStartUtc, dayEndUtc, now, excludeDriverId = null, limit = 300 }) {
  const [rows] = await conn.query(OPEN_RIDES_SQL, [now, dayStartUtc, dayEndUtc, excludeDriverId, excludeDriverId, limit]);
  return rows;
}

module.exports = { findCandidates, findAlternativeTimes, findOpenRides, CANDIDATES_SQL, pointWkt };
