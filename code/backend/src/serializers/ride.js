// Rides as the apps see them. Three shapes:
//   toDriverRide   the driver's own view of a ride: everything, with the booking counts
//   toPublicRide   what anyone else may see: no counts, no GPS distance, no cancel details, plus the driver and the vehicle
//   toRideSummary  a list item: no geometry (addresses only)
// Points are { lng, lat }; the route is [[lng, lat], ...] (what OSRM returned); times are ISO 8601 in UTC.
const turf = require('@turf/turf');
const { iso, coord6 } = require('../lib/serialize');
const { fromCents, toCents } = require('../db/money');
const { photoUrl } = require('./user');

const round2 = n => Math.round(n * 100) / 100;
const estArrivalAt = r => new Date(new Date(r.departure_at).getTime() + r.est_duration_min * 60 * 1000);
const stopsOf = r => (Array.isArray(r.stops) ? r.stops.map(s => ({ seq: s.seq, address: s.address, lng: s.lng, lat: s.lat })) : []);
const money2 = v => fromCents(toCents(String(v ?? 0)));
const km = v => (v === null || v === undefined ? null : Number(v));

// ride: rideRepo.findById (with start, end, routeCoords).
function baseRide(r) {
  return {
    id: r.id,
    status: r.status,
    start: { address: r.start_address, lng: coord6(r.start[0]), lat: coord6(r.start[1]) },
    end: { address: r.end_address, lng: coord6(r.end[0]), lat: coord6(r.end[1]) },
    stops: stopsOf(r),
    route: r.routeCoords.map(([lng, lat]) => [coord6(lng), coord6(lat)]),
    distanceKm: round2(turf.length(turf.lineString(r.routeCoords), { units: 'kilometers' })),
    departureAt: iso(r.departure_at),
    estDurationMin: r.est_duration_min,
    estArrivalAt: iso(estArrivalAt(r)),
    ratePerKm: r.rate_per_km,
    vehicleType: r.vehicle_type,
    seatsTotal: r.seats_total,
    seatsAvailable: r.seats_available,
    startedAt: iso(r.started_at),
    endedAt: iso(r.ended_at),
  };
}

const toDriverRide = (r, counts) => ({
  ...baseRide(r),
  actualKm: km(r.actual_km),
  counts,
  cancelledBy: r.cancelled_by,
  cancelReason: r.cancel_reason,
});

// driver: { user, profile, rating } where user is the driver's `user` row, profile their driver_profile row, rating { average, count }.
const toPublicRide = (r, { user, profile, rating }) => ({
  ...baseRide(r),
  driver: { id: user.id, fullName: user.full_name, photoUrl: photoUrl(user), rating },
  vehicle: { model: profile.vehicle_model, color: profile.vehicle_color, type: profile.vehicle_type },
});

// A row of rideRepo.listByDriver.
const toRideSummary = r => ({
  id: r.id,
  status: r.status,
  startAddress: r.start_address,
  endAddress: r.end_address,
  stops: stopsOf(r),
  departureAt: iso(r.departure_at),
  estDurationMin: r.est_duration_min,
  estArrivalAt: iso(estArrivalAt(r)),
  ratePerKm: r.rate_per_km,
  vehicleType: r.vehicle_type,
  seatsTotal: r.seats_total,
  seatsAvailable: r.seats_available,
  actualKm: km(r.actual_km),
  completedBookings: Number(r.completed_bookings ?? 0), // the history shows the outcome and the money (F48)
  fareTotal: money2(r.fare_total),
  startedAt: iso(r.started_at),
  endedAt: iso(r.ended_at),
  endedBy: r.ended_by,
  cancelledBy: r.cancelled_by,
  cancelReason: r.cancel_reason,
  cancelledAt: iso(r.cancelled_at),
});

module.exports = { toDriverRide, toPublicRide, toRideSummary };
