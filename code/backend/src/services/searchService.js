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
  };
}

// pickup and dropoff are { lng, lat }; date is 'YYYY-MM-DD' (Jordan). Returns { rides, alternativeTimes }.
async function search(deps, userId, { pickup, dropoff, date }, now) {
  const today = ammanToday(now);
  if (date < today || date > addDays(today, DEPARTURE_MAX_LEAD_DAYS)) {
    throw new AppError('DATE_OUT_OF_RANGE', `Choose a date from today up to ${DEPARTURE_MAX_LEAD_DAYS} days ahead.`, { from: today, to: addDays(today, DEPARTURE_MAX_LEAD_DAYS) });
  }
  const { startUtc, endUtc } = ammanDayRange(date);
  const { rides, alternativeTimes } = await searchRides(deps.pool, {
    pickup: [pickup.lng, pickup.lat], dropoff: [dropoff.lng, dropoff.lat], dayStartUtc: startUtc, dayEndUtc: endUtc, now, excludeDriverId: userId,
  });
  const ratings = await ratingRepo.driverSummaries(deps.pool, [...rides, ...alternativeTimes].map(r => r.driver_id));
  return { rides: rides.map(r => toItem(r, ratings)), alternativeTimes: alternativeTimes.map(r => toItem(r, ratings)) };
}

module.exports = { search };
