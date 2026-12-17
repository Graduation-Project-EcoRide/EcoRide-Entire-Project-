// Ride search for a passenger (UC-03 steps 1-3, FR07, FR21). The matching itself is services/search.js (MySQL prefilter, then Turf).
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { ammanToday, ammanDayRange } = require('../lib/time');
const { fromCents } = require('../db/money');
const ratingRepo = require('../db/ratingRepo');
const { searchRides } = require('./search');
const { photoUrl } = require('../serializers/user');
const { DEPARTURE_MAX_LEAD_DAYS } = require('../config/rules');

const MIN = 60 * 1000;
const round2 = n => Math.round(n * 100) / 100;
const round6 = n => Math.round(n * 1e6) / 1e6; // about 0.1 m, like every coordinate in an answer
const pointOf = ([lng, lat]) => ({ lng: round6(lng), lat: round6(lat) });

// The Jordan calendar date `days` after `dateStr`.
const addDays = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

function toItem(c, ratings) {
  return {
    rideId: c.id,
    departureAt: iso(c.departure_at),
    estArrivalAt: iso(new Date(new Date(c.departure_at).getTime() + c.est_duration_min * MIN)),
    seatsAvailable: c.seats_available,
    startAddress: c.start_address,
    endAddress: c.end_address,
    driver: { id: c.driver_id, fullName: c.full_name, photoUrl: photoUrl({ id: c.driver_id, photo_path: c.photo_path }), rating: ratings[c.driver_id] },
    vehicle: { model: c.vehicle_model, color: c.vehicle_color, type: c.vehicle_type },
    pickupDistanceM: Math.round(c.match.pickupDistanceM),
    dropoffDistanceM: Math.round(c.match.dropoffDistanceM),
    segmentKm: round2(c.match.segmentKm),
    fareRange: { min: fromCents(c.fare.min), max: fromCents(c.fare.max) },
    // F55: "exact" passes near both points; otherwise the tier of the wider search, and where to meet and leave the ride
    matchType: c.tier || 'exact',
    meetPickup: pointOf(c.match.pickupOnRoute),
    meetDropoff: pointOf(c.match.dropoffOnRoute),
  };
}

// pickup and dropoff are { lng, lat }; date is 'YYYY-MM-DD' (Jordan). Returns { rides, alternativeTimes, nearby }.
async function search(deps, userId, { pickup, dropoff, date }, now) {
  const today = ammanToday(now);
  if (date < today || date > addDays(today, DEPARTURE_MAX_LEAD_DAYS)) {
    throw new AppError('DATE_OUT_OF_RANGE', `Choose a date from today up to ${DEPARTURE_MAX_LEAD_DAYS} days ahead.`, { from: today, to: addDays(today, DEPARTURE_MAX_LEAD_DAYS) });
  }
  const { startUtc, endUtc } = ammanDayRange(date);
  const { rides, alternativeTimes, nearby } = await searchRides(deps.pool, {
    pickup: [pickup.lng, pickup.lat], dropoff: [dropoff.lng, dropoff.lat], dayStartUtc: startUtc, dayEndUtc: endUtc, now, excludeDriverId: userId,
  });
  const ratings = await ratingRepo.driverSummaries(deps.pool, [...rides, ...alternativeTimes, ...nearby].map(r => r.driver_id));
  const items = list => list.map(r => toItem(r, ratings));
  return { rides: items(rides), alternativeTimes: items(alternativeTimes), nearby: items(nearby) };
}

module.exports = { search };
