// Ride matching and fare range: pure functions, no database (FR07, FR08, FR21).
// Coordinates are [lng, lat] everywhere. Money results are integer cents.
const turf = require('@turf/turf');
const { roundRatioToStep } = require('../db/money');
const { FARE_ROUNDING_CENTS, MIN_FARE_CENTS } = require('../config/rules');

// Exact check after the spatial prefilter. A ride matches when BOTH the pickup and the dropoff are within `radiusM` metres of the
// route and the pickup comes before the dropoff along the route. Returns the details the search results need.
function matchRoute(routeCoords, pickup, dropoff, radiusM) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) throw new TypeError('A route needs at least 2 coordinates');
  if (!(radiusM > 0)) throw new RangeError('radiusM must be positive');
  const line = turf.lineString(routeCoords);
  const p = turf.point(pickup), d = turf.point(dropoff);
  const pickupDistanceM = turf.pointToLineDistance(p, line, { units: 'meters' });
  const dropoffDistanceM = turf.pointToLineDistance(d, line, { units: 'meters' });
  const pickupNearest = turf.nearestPointOnLine(line, p, { units: 'kilometers' });
  const dropoffNearest = turf.nearestPointOnLine(line, d, { units: 'kilometers' });
  const pickupAlongKm = pickupNearest.properties.location;
  const dropoffAlongKm = dropoffNearest.properties.location;
  const matched = pickupDistanceM <= radiusM && dropoffDistanceM <= radiusM && pickupAlongKm < dropoffAlongKm;
  return {
    matched, pickupDistanceM, dropoffDistanceM, pickupAlongKm, dropoffAlongKm, segmentKm: Math.max(dropoffAlongKm - pickupAlongKm, 0),
    // F55: the points of the route nearest to the pickup and the dropoff ([lng, lat]), where a passenger meets and leaves the ride
    pickupOnRoute: pickupNearest.geometry.coordinates, dropoffOnRoute: dropoffNearest.geometry.coordinates,
  };
}

// Rate as integer thousandths of a JOD per km: '0.100' or 0.1 -> 100. More than 3 decimals is an error.
function toMills(rate) {
  const m = String(rate).trim().match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if (!m) throw new TypeError(`Not a rate per km: ${JSON.stringify(rate)}`);
  return Number(m[1]) * 1000 + Number(((m[2] || '') + '000').slice(0, 3));
}

// The fare range a passenger sees (FR21), in cents, each end rounded to the nearest 0.05 (halves up):
//   max = km x rate / 2                (the passenger shares the ride with the driver only)
//   min = km x rate / (seatsTotal + 1) (every seat is taken)
// Neither end is ever below MIN_FARE_CENTS (0.05, F56), so a very short trip is never shown, or charged, as free.
// `segmentKm` is the passenger's own segment. Also used as the fare cap in Phase 11.
function fareRange(segmentKm, ratePerKm, seatsTotal) {
  if (!Number.isFinite(segmentKm) || segmentKm < 0) throw new RangeError('segmentKm must be zero or more');
  if (!Number.isInteger(seatsTotal) || seatsTotal < 1) throw new RangeError('seatsTotal must be at least 1');
  const kmCenti = Math.round(segmentKm * 100);
  const total = kmCenti * toMills(ratePerKm); // hundredths of a km x thousandths of a JOD per km = 1/100000 JOD; so cents = total / 1000, exactly
  return {
    min: Math.max(roundRatioToStep(total, 1000 * (seatsTotal + 1), FARE_ROUNDING_CENTS), MIN_FARE_CENTS),
    max: Math.max(roundRatioToStep(total, 1000 * 2, FARE_ROUNDING_CENTS), MIN_FARE_CENTS),
  };
}

module.exports = { matchRoute, fareRange, toMills };
