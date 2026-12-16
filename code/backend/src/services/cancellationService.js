// Cancellations (FR10, FR18, UC-04, UC-24, F35, F36): the passenger cancels, the driver removes a passenger or cancels the ride, and the previews.
// Every change is one transaction that locks the RIDE first (LOCK ORDER: ride -> booking -> user, see db/bookingRepo.js), and every function returns
// the notifications for the controller to send after the commit.
//   passenger, free      the deposit is released
//   passenger, late      the deposit is forfeited to the driver (walletRepo.forfeitDeposit)
//   driver, free         the deposit is released
//   driver, late         the passenger gets 1.00 JOD compensation FROM the driver (the driver's wallet may go negative) and the deposit is released
// A late action by the driver is checked for the 3-late-cancellations flag straight away (F36).
const { AppError } = require('../lib/errors');
const { fromCents } = require('../db/money');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const bookingRepo = require('../db/bookingRepo');
const rideRepo = require('../db/rideRepo');
const walletRepo = require('../db/walletRepo');
const userRepo = require('../db/userRepo');
const EVENTS = require('../sockets/events');
const { formatAmman } = require('../lib/time');
const { toBooking } = require('../serializers/booking');
const { toDriverRide } = require('../serializers/ride');
const ratingRepo = require('../db/ratingRepo');
const { flagDriverIfNeeded } = require('../jobs/housekeeping');
const rules = require('./cancellationRules');
const { LATE_COMPENSATION } = require('../config/rules');

const D = walletRepo.DEPOSIT_CENTS;
const COMP = fromCents(Math.round(Number(LATE_COMPENSATION) * 100)); // '1.00'
const NONE = '0.00';
const notFound = () => new AppError('NOT_FOUND', 'Booking not found.');
const notStarted = () => new AppError('RIDE_ALREADY_STARTED', 'The ride has already started or ended.');

const updated = (userId, bookingId, status) => ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus: null } });
const rideUpdated = ride => ({ to: 'room', room: `user:${ride.driver_id}`, event: EVENTS.RIDE_UPDATED, payload: { rideId: ride.id, status: ride.status, seatsAvailable: ride.seats_available } });
const flagNotification = flag => ({ to: 'admins', roles: ['support'], event: EVENTS.ADMIN_FLAG, payload: { driverId: flag.driverId, ticketId: flag.ticketId } });

// The booking and its ride, both locked (ride first). The ride is read with FOR UPDATE on purpose: lockRideOf's first statement is a plain read, which fixes
// this transaction's snapshot BEFORE it waits for the ride lock, so a plain read now could show the ride as it was before another transaction (a start, a
// cancellation) committed. A locking read always sees the latest committed row.
async function lockBookingAndRide(conn, bookingId) {
  const rideId = await bookingRepo.lockRideOf(conn, bookingId);
  if (rideId === null) return null;
  const [[ride]] = await conn.query('SELECT id, driver_id, status, departure_at, seats_available FROM ride WHERE id = ? FOR UPDATE', [rideId]);
  const [[booking]] = await conn.query('SELECT id, passenger_id, status, accepted_at FROM booking WHERE id = ? FOR UPDATE', [bookingId]);
  return { ride, booking };
}

async function passengerView(conn, bookingId) {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  return toBooking(v, { ratings: await ratingRepo.driverSummaries(conn, [v.driver.id]) });
}

// ---------------------------------------------------------------------------------------------------------------------
// The passenger cancels (UC-04)
// ---------------------------------------------------------------------------------------------------------------------
async function passengerCancel(deps, passengerId, bookingId, now) {
  const first = await bookingRepo.findById(deps.pool, bookingId);
  if (!first || first.passenger_id !== passengerId) throw notFound();

  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const locked = await lockBookingAndRide(conn, bookingId);
    const { ride, booking } = locked;
    if (booking.status === 'pending') {
      await bookingRepo.cancelPending(conn, bookingId, 'passenger', 'PASSENGER_CANCELLED', now); // releases the hold
      return { late: false, wasPending: true, ride, driverId: ride.driver_id };
    }
    if (booking.status !== 'accepted') throw new AppError('CANNOT_CANCEL', 'This booking can no longer be cancelled.', { status: booking.status });
    const free = rules.passengerCancelIsFree(booking.accepted_at, ride.departure_at, now);
    if ((await bookingRepo.cancelAccepted(conn, bookingId, 'passenger', 'PASSENGER_CANCELLED', now)) !== 1) throw new AppError('CANNOT_CANCEL', 'This booking can no longer be cancelled.');
    if (free) await walletRepo.release(conn, passengerId, D);
    else await walletRepo.forfeitDeposit(conn, { passengerId, driverId: ride.driver_id, bookingId, now });
    return { late: !free, wasPending: false, ride, driverId: ride.driver_id };
  }));

  const [booking, passenger, ride] = await Promise.all([passengerView(deps.pool, bookingId), userRepo.findById(deps.pool, passengerId), rideRepo.findById(deps.pool, first.ride_id)]);
  const notifications = [
    { to: 'user', userId: done.driverId, type: 'BOOKING_CANCELLED_BY_PASSENGER', params: { bookingId, rideId: first.ride_id, passengerName: passenger.full_name, late: String(done.late) } },
    updated(done.driverId, bookingId, 'cancelled'),
    rideUpdated({ id: ride.id, driver_id: ride.driver_id, status: ride.status, seats_available: ride.seats_available }),
  ];
  if (done.late) notifications.push({ to: 'user', userId: done.driverId, type: 'DEPOSIT_RECEIVED', params: { bookingId } });
  return { result: { booking, depositRefunded: !done.late }, notifications };
}

async function passengerPreview(deps, passengerId, bookingId, now) {
  const [rows] = await deps.pool.query(
    'SELECT b.status, b.accepted_at, b.passenger_id, r.departure_at FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id = ?', [bookingId]);
  if (!rows.length || rows[0].passenger_id !== passengerId) throw notFound();
  const b = rows[0];
  if (b.status === 'pending') return { cancellable: true, free: true, rule: 'pending', depositAtRisk: NONE };
  if (b.status !== 'accepted') return { cancellable: false, free: false, rule: null, depositAtRisk: NONE };
  const rule = rules.passengerCancelRule(b.accepted_at, b.departure_at, now);
  return { cancellable: true, free: rule !== 'late', rule, depositAtRisk: rule === 'late' ? fromCents(D) : NONE };
}

// ---------------------------------------------------------------------------------------------------------------------
// The driver removes an accepted passenger (UC-24 4a)
// ---------------------------------------------------------------------------------------------------------------------
async function driverRemovePassenger(deps, driverId, bookingId, reasonCode, now) {
  const first = await bookingRepo.findWithRide(deps.pool, bookingId);
  if (!first || first.driver.id !== driverId) throw notFound();

  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const { ride, booking } = await lockBookingAndRide(conn, bookingId);
    if (!['available', 'full'].includes(ride.status)) throw notStarted();
    if (booking.status !== 'accepted') throw new AppError('NOT_ACCEPTED', 'Only an accepted passenger can be removed.', { status: booking.status });
    const free = rules.driverRemoveIsFree(booking.accepted_at, now);
    if ((await bookingRepo.cancelAccepted(conn, bookingId, 'driver', reasonCode, now)) !== 1) throw new AppError('NOT_ACCEPTED', 'Only an accepted passenger can be removed.');
    if (free) await walletRepo.release(conn, booking.passenger_id, D);
    else await walletRepo.payCompensation(conn, { driverId, passengerId: booking.passenger_id, bookingId, now });
    const flag = free ? null : await flagDriverIfNeeded(conn, driverId, now); // F36: straight away, not at the next hourly run
    return { late: !free, flag, passengerId: booking.passenger_id };
  }));

  const compensation = done.late ? COMP : NONE;
  const [booking, ride] = await Promise.all([bookingRepo.findWithRide(deps.pool, bookingId), rideRepo.findById(deps.pool, first.ride_id)]);
  const notifications = [
    { to: 'user', userId: done.passengerId, type: 'PASSENGER_REMOVED', params: { bookingId, rideId: first.ride_id, compensation } },
    updated(done.passengerId, bookingId, 'cancelled'),
    rideUpdated(ride),
  ];
  if (done.flag) notifications.push(flagNotification(done.flag));
  const view = toBooking(booking, { viewer: 'driver', passengerRating: null });
  return { result: { booking: view, late: done.late, compensation }, notifications };
}

// ---------------------------------------------------------------------------------------------------------------------
// The driver cancels the whole ride (UC-24)
// ---------------------------------------------------------------------------------------------------------------------
async function driverCancelRide(deps, driverId, rideId, reasonCode, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query('SELECT id, driver_id, status, departure_at FROM ride WHERE id = ? FOR UPDATE', [rideId]); // ride first
    if (!rows.length || rows[0].driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
    const ride = rows[0];
    if (!['available', 'full'].includes(ride.status)) throw notStarted();
    const late = !rules.driverCancelIsFree(ride.departure_at, now);
    if ((await rideRepo.cancel(conn, rideId, 'driver', reasonCode, now)) !== 1) throw notStarted();

    const [bookings] = await conn.query("SELECT id, passenger_id, status FROM booking WHERE ride_id = ? AND status IN ('accepted','pending') ORDER BY id FOR UPDATE", [rideId]);
    const compensatedBookingIds = [], cancelledPendingIds = [], affected = [];
    for (const b of bookings) {
      if (b.status === 'accepted') {
        if ((await bookingRepo.cancelAccepted(conn, b.id, 'driver', 'DRIVER_CANCELLED_RIDE', now)) !== 1) continue;
        if (late) {
          await walletRepo.payCompensation(conn, { driverId, passengerId: b.passenger_id, bookingId: b.id, now });
          compensatedBookingIds.push(b.id);
        } else {
          await walletRepo.release(conn, b.passenger_id, D);
        }
      } else {
        if ((await bookingRepo.cancelPending(conn, b.id, 'driver', 'DRIVER_CANCELLED_RIDE', now)) !== 1) continue;
        cancelledPendingIds.push(b.id);
      }
      affected.push({ id: b.id, passengerId: b.passenger_id, compensated: late && b.status === 'accepted' });
    }
    const flag = late ? await flagDriverIfNeeded(conn, driverId, now) : null;
    return { late, flag, compensatedBookingIds, cancelledPendingIds, affected, departureAt: ride.departure_at };
  }));

  const ride = await rideRepo.findById(deps.pool, rideId);
  const departure = formatAmman(new Date(done.departureAt));
  const notifications = [];
  for (const a of done.affected) {
    notifications.push(
      { to: 'user', userId: a.passengerId, type: 'RIDE_CANCELLED', params: { bookingId: a.id, rideId, departure, compensation: a.compensated ? COMP : NONE } },
      updated(a.passengerId, a.id, 'cancelled'));
  }
  notifications.push({ to: 'room', room: `ride:${rideId}`, event: EVENTS.RIDE_UPDATED, payload: { rideId, status: 'cancelled', seatsAvailable: ride.seats_available } }, rideUpdated(ride));
  if (done.flag) notifications.push(flagNotification(done.flag));
  const counts = await rideRepo.countBookings(deps.pool, rideId);
  return {
    result: { ride: toDriverRide(ride, counts), late: done.late, compensatedBookingIds: done.compensatedBookingIds, cancelledPendingIds: done.cancelledPendingIds },
    notifications,
  };
}

async function ridePreview(deps, driverId, rideId, now) {
  const [rows] = await deps.pool.query('SELECT driver_id, status, departure_at FROM ride WHERE id = ?', [rideId]);
  if (!rows.length || rows[0].driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
  if (!['available', 'full'].includes(rows[0].status)) throw notStarted();
  const [[{ n }]] = await deps.pool.query("SELECT COUNT(*) AS n FROM booking WHERE ride_id = ? AND status = 'accepted'", [rideId]);
  const late = !rules.driverCancelIsFree(rows[0].departure_at, now);
  const passengers = Number(n);
  return {
    late, affectedPassengers: passengers,
    compensationPerPassenger: late ? COMP : NONE,
    compensationTotal: fromCents(late ? Math.round(Number(LATE_COMPENSATION) * 100) * passengers : 0),
  };
}

module.exports = { passengerCancel, passengerPreview, driverRemovePassenger, driverCancelRide, ridePreview };
