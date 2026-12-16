// Offering, listing and editing rides (FR01, FR13, FR14, FR24, UC-12, UC-13, UC-22, F22, F31, F38).
// The route comes from OSRM (a network call), so it is computed BEFORE any transaction: no database lock is held while waiting for OSRM.
const { AppError } = require('../lib/errors');
const { wholeSeconds } = require('../lib/clock');
const { iso, coord6 } = require('../lib/serialize');
const { fromCents, toCents } = require('../db/money');
const { withTransaction } = require('../db/tx');
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const driverRepo = require('../db/driverRepo');
const walletRepo = require('../db/walletRepo');
const settingRepo = require('../db/settingRepo');
const userRepo = require('../db/userRepo');
const ratingRepo = require('../db/ratingRepo');
const { matchRoute } = require('./matching');
const { toDriverRide, toPublicRide, toRideSummary } = require('../serializers/ride');
const { DEPARTURE_MIN_LEAD_MIN, DEPARTURE_MAX_LEAD_DAYS, MAX_ACTIVE_RIDES, MAX_STOP_DETOUR_KM } = require('../config/rules');

const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
const UPCOMING = ['available', 'full', 'in_progress'];
const PAST = ['completed', 'cancelled', 'expired'];

const point = p => [p.lng, p.lat];
const toPlace = p => ({ address: p.address, coord: point(p) });
const round2 = n => Math.round(n * 100) / 100;

// The departure must be 90 minutes to 7 days ahead; both limits are included.
function assertWindow(departureAt, now) {
  const earliest = new Date(now.getTime() + DEPARTURE_MIN_LEAD_MIN * MIN), latest = new Date(now.getTime() + DEPARTURE_MAX_LEAD_DAYS * DAY);
  if (departureAt < earliest || departureAt > latest) {
    throw new AppError('DEPARTURE_OUT_OF_WINDOW', 'The departure must be between 90 minutes and 7 days from now.', { earliest: iso(earliest), latest: iso(latest) });
  }
}

// seats: 1 up to the vehicle's capacity minus one (the driver takes a seat).
function assertSeats(seats, capacity) {
  const max = capacity - 1;
  if (seats < 1 || seats > max) throw new AppError('SEATS_OUT_OF_RANGE', `Seats must be between 1 and ${max} for this vehicle.`, { max });
}

// The route through start, stops (in order) and end. A stop that adds more than 15 km compared with the route without it is refused (UC-13 4a).
// Returns the OSRM route { coordinates, distanceKm, durationMin }.
async function planRoute(deps, start, stops, end) {
  const points = [start, ...stops, end].map(point);
  const route = await deps.maps.osrm.route(points);
  if (stops.length) {
    const without = await Promise.all(stops.map((_, i) => deps.maps.osrm.route(points.filter((__, j) => j !== i + 1))));
    const index = without.findIndex(w => route.distanceKm - w.distanceKm > MAX_STOP_DETOUR_KM);
    if (index !== -1) {
      throw new AppError('STOP_DETOUR_TOO_LONG', `Stop ${index + 1} adds more than ${MAX_STOP_DETOUR_KM} km to the route. Choose a closer stop.`,
        { stopIndex: index, extraKm: round2(route.distanceKm - without[index].distanceKm), maxKm: MAX_STOP_DETOUR_KM });
    }
  }
  return route;
}

const notApproved = () => new AppError('DRIVER_NOT_APPROVED', 'You are not an approved driver.');
const vehicleChangePending = () => new AppError('VEHICLE_CHANGE_PENDING', 'A vehicle change is waiting for review. Rides cannot be created until it is decided.');

async function driverView(conn, rideId) {
  const [ride, counts] = await Promise.all([rideRepo.findById(conn, rideId), rideRepo.countBookings(conn, rideId)]);
  return toDriverRide(ride, counts);
}

// ---------------------------------------------------------------------------------------------------------------------
// Offer a ride (UC-12, UC-13)
// ---------------------------------------------------------------------------------------------------------------------
async function createRide(deps, driverId, body, now) {
  const departureAt = wholeSeconds(body.departureAt); // DATETIME has whole seconds (see lib/clock.js)
  const stops = body.stops || [];
  assertWindow(departureAt, now);
  const profile = await driverRepo.findByUserId(deps.pool, driverId);
  if (!profile || profile.driver_status !== 'approved') throw notApproved();
  if (profile.pending_vehicle !== null) throw vehicleChangePending();
  assertSeats(body.seats, profile.seat_capacity);

  const route = await planRoute(deps, body.start, stops, body.end);

  const rideId = await withTransaction(deps.pool, async conn => {
    // Locking the profile makes one driver's creations run one after the other, so the limit of 4 cannot be raced.
    const [rows] = await conn.query('SELECT driver_status, pending_vehicle FROM driver_profile WHERE user_id = ? FOR UPDATE', [driverId]);
    if (!rows.length || rows[0].driver_status !== 'approved') throw notApproved();
    if (rows[0].pending_vehicle !== null) throw vehicleChangePending();

    if ((await rideRepo.countActiveByDriver(conn, driverId)) >= MAX_ACTIVE_RIDES) {
      throw new AppError('ACTIVE_RIDE_LIMIT', 'Active ride limit reached: complete or cancel a ride first.', { max: MAX_ACTIVE_RIDES });
    }
    const required = toCents(await settingRepo.get(conn, 'driver_min_balance'));
    const { availableCents } = await walletRepo.getBalances(conn, driverId);
    if (availableCents < required) {
      throw new AppError('BALANCE_BELOW_DRIVER_MINIMUM', 'Top up your wallet to offer rides.', { required: fromCents(required), available: fromCents(availableCents) });
    }
    const { from, to } = rideRepo.windowFor(departureAt, route.durationMin);
    if (await rideRepo.userHasOverlap(conn, driverId, from, to)) {
      throw new AppError('SCHEDULE_OVERLAP', 'This ride overlaps another ride or booking of yours.');
    }
    // RideError RIDE_AFTER_REVERIFICATION (FR01) is turned into a 422 by the error handler.
    const id = await rideRepo.create(conn, {
      driverId, start: toPlace(body.start), end: toPlace(body.end), routeCoords: route.coordinates,
      stops: stops.map(toPlace), departureAt, estDurationMin: route.durationMin, seats: body.seats,
    });
    if (id === null) throw notApproved();
    return id;
  });
  return driverView(deps.pool, rideId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------------

// The driver's rides. upcoming: soonest first; past and all: newest first.
async function listMine(deps, driverId, { status, limit, offset }) {
  const statuses = status === 'upcoming' ? UPCOMING : status === 'past' ? PAST : undefined;
  const rows = await rideRepo.listByDriver(deps.pool, driverId, { statuses, limit, offset, order: status === 'upcoming' ? 'asc' : 'desc' });
  return rows.map(toRideSummary);
}

// The driver sees everything. Anyone else sees the public view of a ride that is available or full, or of a ride they have a booking on.
async function getRide(deps, userId, rideId) {
  const ride = await rideRepo.findById(deps.pool, rideId);
  if (!ride) throw new AppError('NOT_FOUND', 'Ride not found.');
  if (ride.driver_id === userId) return toDriverRide(ride, await rideRepo.countBookings(deps.pool, rideId));
  if (!['available', 'full'].includes(ride.status)) {
    const [mine] = await deps.pool.query('SELECT 1 FROM booking WHERE ride_id = ? AND passenger_id = ? LIMIT 1', [rideId, userId]);
    if (!mine.length) throw new AppError('NOT_FOUND', 'Ride not found.');
  }
  const [user, profile, rating] = await Promise.all([userRepo.findById(deps.pool, ride.driver_id), driverRepo.findByUserId(deps.pool, ride.driver_id), ratingRepo.ratingSummary(deps.pool, ride.driver_id)]);
  return toPublicRide(ride, { user, profile, rating: rating.asDriver });
}

// ---------------------------------------------------------------------------------------------------------------------
// Edit a ride (FR24, UC-22)
// ---------------------------------------------------------------------------------------------------------------------
// Before any acceptance the driver may change everything. After the first acceptance only the number of seats, and only upwards
// (otherwise: cancel the ride and create a new one). Pending requests are re-checked against a changed route (F38).
async function editRide(deps, driverId, rideId, body, now) {
  const current = await rideRepo.findById(deps.pool, rideId);
  if (!current || current.driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
  if (!['available', 'full'].includes(current.status)) throw new AppError('RIDE_NOT_EDITABLE', 'Only a ride that has not started can be edited.');
  const profile = await driverRepo.findByUserId(deps.pool, driverId);
  if (body.seats !== undefined) assertSeats(body.seats, profile.seat_capacity);

  const departureAt = body.departureAt ? wholeSeconds(body.departureAt) : null;
  if (departureAt) assertWindow(departureAt, now);

  // The route is recomputed only when a place changed, and only if nobody has been accepted (checked again under the lock below).
  const routeChanged = body.start !== undefined || body.end !== undefined || body.stops !== undefined;
  const acceptedBefore = (await rideRepo.countBookings(deps.pool, rideId)).accepted;
  let route = null;
  if (routeChanged && acceptedBefore === 0) {
    const merged = {
      start: body.start || { address: current.start_address, lng: coord6(current.start[0]), lat: coord6(current.start[1]) },
      end: body.end || { address: current.end_address, lng: coord6(current.end[0]), lat: coord6(current.end[1]) },
      stops: body.stops !== undefined ? body.stops : (current.stops || []).map(s => ({ address: s.address, lng: s.lng, lat: s.lat })),
    };
    if (merged.stops.length > 5) throw new AppError('VALIDATION_FAILED', 'A ride can have at most 5 stops.', [{ path: 'stops', message: 'At most 5 stops' }]);
    route = await planRoute(deps, merged.start, merged.stops, merged.end);
  }

  const notifications = [];
  await withTransaction(deps.pool, async conn => {
    const [locked] = await conn.query('SELECT status FROM ride WHERE id = ? FOR UPDATE', [rideId]);
    if (!['available', 'full'].includes(locked[0].status)) throw new AppError('RIDE_NOT_EDITABLE', 'Only a ride that has not started can be edited.');
    const counts = await rideRepo.countBookings(conn, rideId);

    if (counts.accepted + counts.onBoard > 0) {
      // After the first acceptance: only more seats.
      if (Object.keys(body).some(k => k !== 'seats')) throw new AppError('RIDE_LOCKED_AFTER_ACCEPTANCE', 'Cancel and create a new ride to change this.');
      if (body.seats <= current.seats_total) {
        throw body.seats < counts.accepted + counts.onBoard
          ? new AppError('SEATS_BELOW_ACCEPTED', 'You cannot offer fewer seats than the passengers already accepted.', { accepted: counts.accepted + counts.onBoard })
          : new AppError('SEATS_CAN_ONLY_INCREASE', 'After a passenger is accepted you can only add seats.', { current: current.seats_total });
      }
      if ((await rideRepo.increaseSeats(conn, rideId, body.seats)) !== 1) throw new AppError('RIDE_NOT_EDITABLE', 'The ride changed. Try again.');
      return;
    }
    if (routeChanged && !route) throw new AppError('RIDE_NOT_EDITABLE', 'The ride changed while you edited it. Try again.'); // someone was accepted meanwhile

    const fields = {};
    if (body.start) fields.start = toPlace(body.start);
    if (body.end) fields.end = toPlace(body.end);
    if (body.stops !== undefined) fields.stops = body.stops.map(toPlace);
    if (route) { fields.routeCoords = route.coordinates; fields.estDurationMin = route.durationMin; }
    if (departureAt) fields.departureAt = departureAt;

    if (departureAt || route) {
      const { from, to } = rideRepo.windowFor(departureAt || new Date(current.departure_at), route ? route.durationMin : current.est_duration_min);
      if (await rideRepo.userHasOverlap(conn, driverId, from, to, { excludeRideId: rideId })) throw new AppError('SCHEDULE_OVERLAP', 'This ride would overlap another ride or booking of yours.');
    }
    // RideError RIDE_AFTER_REVERIFICATION is turned into a 422 by the error handler.
    if (Object.keys(fields).length && (await rideRepo.updateBeforeAcceptance(conn, rideId, fields)) !== 1) throw new AppError('RIDE_NOT_EDITABLE', 'The ride changed while you edited it. Try again.');
    if (body.seats !== undefined && body.seats !== current.seats_total && (await rideRepo.updateSeatsBeforeAcceptance(conn, rideId, body.seats)) !== 1) {
      throw new AppError('RIDE_NOT_EDITABLE', 'The ride changed while you edited it. Try again.');
    }

    // Pending requests: tell them the ride changed; after a route change, re-check each one (FR24 exception 2, F38).
    if (Object.keys(fields).length) {
      const radiusM = Math.round(Number(await settingRepo.get(conn, 'match_radius_km')) * 1000);
      const [pending] = await conn.query("SELECT id, passenger_id FROM booking WHERE ride_id = ? AND status = 'pending' ORDER BY id FOR UPDATE", [rideId]);
      for (const p of pending) {
        if (route) {
          const b = await bookingRepo.findById(conn, p.id);
          const m = matchRoute(route.coordinates, b.pickup, b.dropoff, radiusM);
          if (!m.matched) {
            await bookingRepo.cancelPending(conn, p.id, 'system', 'ROUTE_CHANGED', now); // releases the hold
            notifications.push({ to: 'user', userId: p.passenger_id, type: 'BOOKING_CANCELLED_ROUTE_CHANGED', params: { bookingId: p.id, rideId } });
            continue;
          }
          await bookingRepo.updatePlannedKm(conn, p.id, round2(m.segmentKm));
        }
        notifications.push({ to: 'user', userId: p.passenger_id, type: 'RIDE_UPDATED', params: { bookingId: p.id, rideId } });
      }
    }
  });
  return { ride: await driverView(deps.pool, rideId), notifications };
}

module.exports = { createRide, listMine, getRide, editRide, UPCOMING, PAST };
