// The trip itself: starting the ride (UC-26 step 1, FR16) and reading the driver's live location (FR11, F50).
// The live positions are kept by sockets/tracker.js (in memory); this service decides who may start and who may look.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const EVENTS = require('../sockets/events');
const { toDriverRide } = require('../serializers/ride');
const { START_EARLY_MIN, START_LATE_MIN } = require('../config/rules');

const MIN = 60 * 1000;

// Returns { ride, notifications }. Locks the ride (the first lock of the order ride -> booking -> user).
async function startRide(deps, driverId, rideId, { backgroundLocationGranted }, now) {
  if (backgroundLocationGranted !== true) {
    throw new AppError('LOCATION_PERMISSION_REQUIRED', 'Allow location access in the background to start the ride, so passengers can follow you.');
  }
  const passengerIds = await withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query('SELECT driver_id, status, departure_at FROM ride WHERE id = ? FOR UPDATE', [rideId]);
    if (!rows.length || rows[0].driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
    const ride = rows[0];
    if (!['available', 'full'].includes(ride.status)) throw new AppError('RIDE_NOT_STARTABLE', 'This ride cannot be started.', { status: ride.status });

    const departure = new Date(ride.departure_at).getTime();
    const opensAt = new Date(departure - START_EARLY_MIN * MIN), closesAt = new Date(departure + START_LATE_MIN * MIN);
    if (now < opensAt || now > closesAt) {
      throw new AppError('START_WINDOW_CLOSED', `A ride can be started from ${START_EARLY_MIN} minutes before to ${START_LATE_MIN} minutes after its departure time.`, { opensAt: iso(opensAt), closesAt: iso(closesAt) });
    }
    const accepted = await bookingRepo.listForRide(conn, rideId, { statuses: ['accepted'] });
    if (!accepted.length) throw new AppError('NO_ACCEPTED_BOOKING', 'No passenger has been accepted on this ride yet.');
    if ((await rideRepo.start(conn, rideId, now)) !== 1) throw new AppError('RIDE_NOT_STARTABLE', 'This ride cannot be started.');
    return accepted.map(b => b.passenger_id);
  });

  deps.tracker.begin(rideId); // after the commit: from now on fixes are accepted
  const ride = await rideRepo.findById(deps.pool, rideId);
  const payload = { rideId, status: ride.status, seatsAvailable: ride.seats_available };
  const notifications = passengerIds.map(userId => ({ to: 'user', userId, type: 'RIDE_STARTED', params: { rideId } }));
  notifications.push({ to: 'room', room: `ride:${rideId}`, event: EVENTS.RIDE_UPDATED, payload }, { to: 'room', room: `user:${driverId}`, event: EVENTS.RIDE_UPDATED, payload });
  return { ride: toDriverRide(ride, await rideRepo.countBookings(deps.pool, rideId)), notifications };
}

// The ride's driver, or a passenger whose booking on it is accepted or on board (F50). The position is the last one the driver sent.
async function getLocation(deps, userId, rideId) {
  const [rows] = await deps.pool.query('SELECT driver_id, status FROM ride WHERE id = ?', [rideId]);
  if (!rows.length) throw new AppError('NOT_FOUND', 'Ride not found.');
  if (rows[0].driver_id !== userId) {
    const [mine] = await deps.pool.query("SELECT 1 FROM booking WHERE ride_id = ? AND passenger_id = ? AND status IN ('accepted','on_board') LIMIT 1", [rideId, userId]);
    if (!mine.length) throw new AppError('FORBIDDEN', 'You cannot follow this ride.');
  }
  if (rows[0].status !== 'in_progress') throw new AppError('RIDE_NOT_IN_PROGRESS', 'This ride is not in progress.');
  const last = deps.tracker.lastLocation(rideId);
  if (!last) throw new AppError('NO_LOCATION_YET', 'The driver has not shared a location yet.');
  return { lng: last.lng, lat: last.lat, updatedAt: iso(last.at) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The passenger's progress and the end of the ride (UC-26 steps 2-6, FR16, FR21, FR22, F26, F44)
// Every function is one transaction that locks the ride first (ride -> booking -> user), requires the caller to be the ride's driver and the
// ride to be in progress, and returns the notifications for the controller. A deadlock victim is run again; the tracker's gap flags are only
// PEEKED at inside the transaction and cleared after the commit, so a repeated or rolled-back run does not lose them.
// ---------------------------------------------------------------------------------------------------------------------
const { fromCents } = require('../db/money');
const { retryOnDeadlock } = require('../db/tx');
const { GEO_IN, pointWkt } = require('../db/geo');
const walletRepo = require('../db/walletRepo');
const ratingRepo = require('../db/ratingRepo');
const completion = require('./completion');
const { formatAmman } = require('../lib/time');
const { toBooking } = require('../serializers/booking');
const { NO_SHOW_WAIT_MIN, ARRIVED_RADIUS_M, NO_SHOW_DISPUTE_HOURS } = require('../config/rules');

const D = walletRepo.DEPOSIT_CENTS;
const HOUR = 60 * MIN;
const notFound = () => new AppError('NOT_FOUND', 'Booking not found.');

const updated = (userId, bookingId, status, paymentStatus = null) =>
  ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus } });

// Locks the booking's ride, checks that the driver owns it and that it is in progress, then locks the booking.
async function lockInProgress(conn, driverId, bookingId) {
  const rideId = await bookingRepo.lockRideOf(conn, bookingId);
  if (rideId === null) throw notFound();
  // FOR UPDATE: a locking read sees the latest committed row (see cancellationService.lockBookingAndRide: a plain read here could be stale).
  const [[ride]] = await conn.query('SELECT id, driver_id, status, actual_km FROM ride WHERE id = ? FOR UPDATE', [rideId]);
  if (ride.driver_id !== driverId) throw notFound();
  if (ride.status !== 'in_progress') throw new AppError('RIDE_NOT_IN_PROGRESS', 'This ride is not in progress.');
  const [[booking]] = await conn.query('SELECT id, passenger_id, status, arrived_at, payment_method FROM booking WHERE id = ? FOR UPDATE', [bookingId]);
  return { ride, booking };
}

// The booking in the driver's view.
async function driverView(conn, bookingId) {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  const ratings = await ratingRepo.passengerSummaries(conn, [v.passenger_id]);
  return toBooking(v, { viewer: 'driver', passengerRating: ratings[v.passenger_id] });
}

// What is said to people when a rider has been dropped off and their fare is known.
function dropOffNotifications({ bookingId, rideId, passengerId, driverId, method, fareCents, paid }) {
  const fare = fromCents(fareCents), params = { bookingId, rideId, fare };
  const out = [{ to: 'user', userId: passengerId, type: 'DROPPED_OFF', params: { ...params, method } }, updated(passengerId, bookingId, 'completed', paid ? 'paid' : 'unpaid')];
  if (method === 'cash') {
    out.push({ to: 'user', userId: passengerId, type: 'CASH_DUE', params }, { to: 'user', userId: driverId, type: 'CASH_CONFIRM_REQUEST', params });
  } else if (paid) {
    out.push(
      { to: 'user', userId: passengerId, type: 'FARE_PAID', params }, { to: 'user', userId: driverId, type: 'FARE_PAID', params },
      { to: 'user', userId: passengerId, type: 'RATE_TRIP', params: { bookingId, rideId } }, { to: 'user', userId: driverId, type: 'RATE_TRIP', params: { bookingId, rideId } });
  } else {
    out.push({ to: 'user', userId: passengerId, type: 'TOP_UP_TO_PAY', params });
  }
  return out;
}

// The driver reached the pickup point: the position must be within 150 m of it (F44).
async function markArrived(deps, driverId, bookingId, { lng, lat }, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const { ride, booking } = await lockInProgress(conn, driverId, bookingId);
    if ((await bookingRepo.markArrived(conn, bookingId, [lng, lat], now)) !== 1) {
      if (booking.status !== 'accepted') throw new AppError('NOT_ACCEPTED', 'This booking is not accepted.', { status: booking.status });
      if (booking.arrived_at) throw new AppError('ALREADY_ARRIVED', 'The arrival was already recorded.');
      const [[d]] = await conn.query(`SELECT ST_Distance(pickup_point, ${GEO_IN}) AS metres FROM booking WHERE id = ?`, [pointWkt([lng, lat]), bookingId]);
      throw new AppError('TOO_FAR_FROM_PICKUP', `You must be within ${ARRIVED_RADIUS_M} m of the pickup point.`, { distanceM: Math.round(Number(d.metres)), maxM: ARRIVED_RADIUS_M });
    }
    return { rideId: ride.id, passengerId: booking.passenger_id };
  }));
  return {
    result: await driverView(deps.pool, bookingId),
    notifications: [{ to: 'user', userId: done.passengerId, type: 'DRIVER_ARRIVED', params: { bookingId, rideId: done.rideId } }, updated(done.passengerId, bookingId, 'accepted')],
  };
}

// The passenger boards: the GPS distance at this moment is saved (km_at_pickup). The chat closes by itself: the booking is no longer accepted (FR23).
async function markOnBoard(deps, driverId, bookingId) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const { ride, booking } = await lockInProgress(conn, driverId, bookingId);
    await deps.tracker.ensure(conn, ride.id); // after a restart the state is rebuilt from the database
    const km = deps.tracker.kmFor(ride.id) ?? Number(ride.actual_km ?? 0);
    if ((await bookingRepo.markOnBoard(conn, bookingId, km.toFixed(2))) !== 1) {
      if (booking.status !== 'accepted') throw new AppError('NOT_ACCEPTED', 'This booking is not accepted.', { status: booking.status });
      throw new AppError('NOT_ARRIVED_YET', 'Mark that you have arrived at the pickup point first.');
    }
    return { rideId: ride.id, passengerId: booking.passenger_id };
  }));
  deps.tracker.onBoard(done.rideId, bookingId); // a boarding passenger starts without a gap
  return { result: await driverView(deps.pool, bookingId), notifications: [updated(done.passengerId, bookingId, 'on_board')] };
}

// No-show (FR22): the passenger arrived, 10 minutes passed, nobody boarded. The deposit goes to the driver; the passenger may dispute for 48 hours.
async function markNoShow(deps, driverId, bookingId, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const { ride, booking } = await lockInProgress(conn, driverId, bookingId);
    if ((await bookingRepo.markNoShow(conn, bookingId, now)) !== 1) {
      if (booking.status !== 'accepted' || !booking.arrived_at) throw new AppError('NOT_ARRIVED_YET', 'You can mark a no-show only after you have arrived and waited.');
      throw new AppError('NO_SHOW_TOO_EARLY', `Wait ${NO_SHOW_WAIT_MIN} minutes after arriving before marking a no-show.`, { allowedAt: new Date(new Date(booking.arrived_at).getTime() + NO_SHOW_WAIT_MIN * MIN).toISOString() });
    }
    await walletRepo.forfeitDeposit(conn, { passengerId: booking.passenger_id, driverId, bookingId, now });
    return { rideId: ride.id, passengerId: booking.passenger_id };
  }));
  const disputeUntil = formatAmman(new Date(now.getTime() + NO_SHOW_DISPUTE_HOURS * HOUR));
  return {
    result: await driverView(deps.pool, bookingId),
    notifications: [
      { to: 'user', userId: done.passengerId, type: 'MARKED_NO_SHOW', params: { bookingId, rideId: done.rideId, disputeUntil } },
      { to: 'user', userId: driverId, type: 'DEPOSIT_RECEIVED', params: { bookingId } },
      updated(done.passengerId, bookingId, 'no_show'),
    ],
  };
}

// One passenger is dropped off before the end of the ride. A GPS gap on their trip means no km reading: the fare uses planned_km (O5, F44).
async function dropOff(deps, driverId, bookingId, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const { ride, booking } = await lockInProgress(conn, driverId, bookingId);
    await deps.tracker.ensure(conn, ride.id);
    const gap = deps.tracker.peekGap(ride.id, bookingId, now);
    const kmAtDropoff = gap ? null : (deps.tracker.kmFor(ride.id) ?? Number(ride.actual_km));
    const r = await completion.dropOffRider(conn, { bookingId, kmAtDropoff, now }); // CompletionError NOT_IN_PROGRESS is a 409 in the error handler
    if (!r) throw new AppError('NOT_ON_BOARD', 'This passenger is not on board.', { status: booking.status });
    return { ...r, rideId: ride.id, booking };
  }));
  deps.tracker.clearGap(done.rideId, bookingId);
  const view = await driverView(deps.pool, bookingId);
  return {
    result: { booking: view, fare: fromCents(done.fareCents), paid: done.paid, fallback: done.fallback },
    notifications: dropOffNotifications({ bookingId, rideId: done.rideId, passengerId: done.booking.passenger_id, driverId, method: done.booking.payment_method, fareCents: done.fareCents, paid: done.paid }),
  };
}

// End the ride (UC-26 5-6). Riders with a GPS gap are dropped off first without a km reading (planned_km, F44); the others are dropped at the
// distance driven; fares and the commission are charged; accepted passengers who never boarded are cancelled with the deposit released (F26).
async function endRide(deps, driverId, rideId, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query('SELECT driver_id, status FROM ride WHERE id = ? FOR UPDATE', [rideId]); // ride first
    if (!rows.length || rows[0].driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
    if (rows[0].status !== 'in_progress') throw new AppError('RIDE_NOT_IN_PROGRESS', 'This ride is not in progress.');
    await deps.tracker.ensure(conn, rideId);

    const [onBoard] = await conn.query("SELECT id FROM booking WHERE ride_id = ? AND status = 'on_board' ORDER BY id", [rideId]);
    const early = [], gapIds = [];
    for (const { id } of onBoard) {
      if (!deps.tracker.peekGap(rideId, id, now)) continue;
      const r = await completion.dropOffRider(conn, { bookingId: id, kmAtDropoff: null, now });
      if (r) { early.push({ bookingId: id, fareCents: r.fareCents, fallback: r.fallback, paid: r.paid }); gapIds.push(id); }
    }
    const km = deps.tracker.kmFor(rideId);
    const completed = await completion.completeRide(conn, rideId, 'driver', km > 0 ? km : null, now); // no fix at all: the route length is used (O5)

    const cancelledNotBoarded = [];
    for (const id of completed.leftoverAcceptedIds) {
      const [[b]] = await conn.query('SELECT passenger_id FROM booking WHERE id = ?', [id]);
      if ((await bookingRepo.cancelAcceptedOnEndedRide(conn, id, now)) === 1) {
        await walletRepo.release(conn, b.passenger_id, D);
        cancelledNotBoarded.push({ id, passengerId: b.passenger_id });
      }
    }
    const fares = [...early, ...completed.fares].sort((a, b) => a.bookingId - b.bookingId);
    const [who] = fares.length ? await conn.query('SELECT id, passenger_id, payment_method FROM booking WHERE id IN (?)', [fares.map(f => f.bookingId)]) : [[]];
    return { completed, fares, gapIds, cancelledNotBoarded, who: Object.fromEntries(who.map(w => [w.id, w])) };
  }));

  for (const id of done.gapIds) deps.tracker.clearGap(rideId, id);
  deps.tracker.end(rideId);
  const notifications = [];
  for (const f of done.fares) {
    const w = done.who[f.bookingId];
    notifications.push(...dropOffNotifications({ bookingId: f.bookingId, rideId, passengerId: w.passenger_id, driverId, method: w.payment_method, fareCents: f.fareCents, paid: f.paid }));
  }
  for (const c of done.cancelledNotBoarded) {
    notifications.push({ to: 'user', userId: c.passengerId, type: 'BOOKING_CANCELLED_NOT_BOARDED', params: { bookingId: c.id, rideId } }, updated(c.passengerId, c.id, 'cancelled'));
  }
  const ride = await rideRepo.findById(deps.pool, rideId);
  const payload = { rideId, status: ride.status, seatsAvailable: ride.seats_available };
  notifications.push({ to: 'room', room: `ride:${rideId}`, event: EVENTS.RIDE_UPDATED, payload }, { to: 'room', room: `user:${driverId}`, event: EVENTS.RIDE_UPDATED, payload });
  return {
    result: {
      ride: toDriverRide(ride, await rideRepo.countBookings(deps.pool, rideId)),
      actualKm: done.completed.actualKm,
      fares: done.fares.map(f => ({ bookingId: f.bookingId, fare: fromCents(f.fareCents), paid: f.paid, fallback: f.fallback })),
      commission: done.completed.commissionCents === null ? null : fromCents(done.completed.commissionCents),
      cancelledNotBoardedIds: done.cancelledNotBoarded.map(c => c.id),
    },
    notifications,
  };
}

module.exports = { dropOffNotifications, startRide, getLocation, markArrived, markOnBoard, markNoShow, dropOff, endRide };
