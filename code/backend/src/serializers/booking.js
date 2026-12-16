// A booking as the apps see it (backend roadmap B15). The same shape for the passenger and, from B16, the driver.
//   v       a row of bookingRepo.findWithRide / listViewForPassenger
//   ratings { [driverId]: { average, count } } from ratingRepo.driverSummaries
//   viewer  'passenger' (default) or 'driver'. The driver's view adds `passenger`, and `rating` is turned around:
//           `given` is always the rating the viewer gave, `received` the one they got.
const { iso, money, coord6 } = require('../lib/serialize');
const { fromCents } = require('../db/money');
const { fareRange } = require('../services/matching');
const { photoUrl } = require('./user');
const { REQUEST_EXPIRY_HOURS, REQUEST_EXPIRY_BEFORE_DEP_MIN } = require('../config/rules');

const MIN = 60 * 1000;
const WITH_PLATE = ['accepted', 'on_board', 'completed'];
const km = n => Number(n);

// A pending request expires 12 hours after it was made or 30 minutes before the ride leaves, whichever comes first.
function expiresAt(v) {
  if (v.status !== 'pending') return null;
  const byAge = new Date(v.requested_at).getTime() + REQUEST_EXPIRY_HOURS * 60 * MIN;
  const byDeparture = new Date(v.ride.departure_at).getTime() - REQUEST_EXPIRY_BEFORE_DEP_MIN * MIN;
  return new Date(Math.min(byAge, byDeparture));
}

function toBooking(v, { ratings = {}, viewer = 'passenger', passengerRating = null } = {}) {
  const range = fareRange(km(v.planned_km), v.ride.rate_per_km, v.ride.seats_total);
  const departure = new Date(v.ride.departure_at).getTime();
  const asDriver = viewer === 'driver';
  const out = {
    id: v.id,
    rideId: v.ride_id,
    status: v.status,
    paymentMethod: v.payment_method,
    pickup: { address: v.pickup_address, lng: coord6(v.pickup[0]), lat: coord6(v.pickup[1]) },
    dropoff: { address: v.dropoff_address, lng: coord6(v.dropoff[0]), lat: coord6(v.dropoff[1]) },
    plannedKm: km(v.planned_km),
    fareRange: { min: fromCents(range.min), max: fromCents(range.max) },
    fare: money(v.fare),
    paymentStatus: v.payment_status,
    requestedAt: iso(v.requested_at),
    expiresAt: iso(expiresAt(v)),
    acceptedAt: iso(v.accepted_at),
    arrivedAt: iso(v.arrived_at),
    completedAt: iso(v.completed_at),
    cancelledBy: v.cancelled_by,
    reasonCode: v.reason_code,
    chatOpen: v.status === 'pending' || v.status === 'accepted', // F54
    ride: {
      departureAt: iso(v.ride.departure_at),
      estArrivalAt: iso(new Date(departure + v.ride.est_duration_min * MIN)),
      status: v.ride.status,
      startAddress: v.ride.start_address,
      endAddress: v.ride.end_address,
      driver: { id: v.driver.id, fullName: v.driver.full_name, photoUrl: photoUrl(v.driver), rating: ratings[v.driver.id] || { average: null, count: 0 } },
      vehicle: { model: v.vehicle.model, color: v.vehicle.color, type: v.vehicle.type, plateNumber: WITH_PLATE.includes(v.status) || asDriver ? v.vehicle.plate_number : null },
    },
    rating: asDriver
      ? { given: v.rating_for_passenger ?? null, received: v.rating_for_driver ?? null }
      : { given: v.rating_for_driver ?? null, received: v.rating_for_passenger ?? null },
  };
  if (asDriver) out.passenger = { id: v.passenger.id, fullName: v.passenger.full_name, photoUrl: photoUrl(v.passenger), rating: passengerRating };
  return out;
}

module.exports = { toBooking, expiresAt };
