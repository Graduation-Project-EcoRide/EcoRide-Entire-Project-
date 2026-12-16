// The driver's side of booking requests (UC-14, FR15, F14, F37, NFR07): the lists, accept and reject.
// LOCK ORDER: ride -> booking -> user (db/bookingRepo.js does the locking; every repository call here is made inside ONE transaction).
const { AppError } = require('../lib/errors');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const bookingRepo = require('../db/bookingRepo');
const ratingRepo = require('../db/ratingRepo');
const EVENTS = require('../sockets/events');
const { toBooking, expiresAt } = require('../serializers/booking');

const notFound = () => new AppError('NOT_FOUND', 'Booking not found.');

// A request that is no longer pending. A passenger whose request was auto-rejected because a parallel accept took the last seat is told
// the ride is full, not just "not pending" (NFR07).
function notPending(v) {
  if (v.status === 'rejected' && v.reason_code === 'RIDE_FULL') return new AppError('RIDE_FULL', 'The ride is full.');
  return new AppError('NOT_PENDING', `This request is ${v.status}, not pending.`, { status: v.status });
}

const updated = (userId, bookingId, status) => ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus: null } });
const rideUpdated = (driverId, ride) => ({ to: 'room', room: `user:${driverId}`, event: EVENTS.RIDE_UPDATED, payload: { rideId: ride.id, status: ride.status, seatsAvailable: ride.seats_available } });

// The booking in the driver's view, or 404 when the booking does not exist or its ride is not this driver's.
async function ownedBooking(conn, driverId, bookingId) {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  if (!v || v.driver.id !== driverId) throw notFound();
  return v;
}

async function driverViews(conn, rows) {
  const ratings = await ratingRepo.passengerSummaries(conn, rows.map(r => r.passenger_id));
  return rows.map(v => toBooking(v, { viewer: 'driver', passengerRating: ratings[v.passenger_id] }));
}

async function assertOwnRide(conn, driverId, rideId) {
  const [rows] = await conn.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
  if (!rows.length || rows[0].driver_id !== driverId) throw new AppError('NOT_FOUND', 'Ride not found.');
}

// ---------------------------------------------------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------------------------------------------------
async function listRequests(deps, driverId, rideId) {
  await assertOwnRide(deps.pool, driverId, rideId);
  return driverViews(deps.pool, await bookingRepo.listViewForRide(deps.pool, rideId, { statuses: ['pending'] }));
}

async function listBookings(deps, driverId, rideId, { status }) {
  await assertOwnRide(deps.pool, driverId, rideId);
  return driverViews(deps.pool, await bookingRepo.listViewForRide(deps.pool, rideId, { statuses: status ? [status] : undefined }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Accept (UC-14 step 4, FR15, NFR07)
// ---------------------------------------------------------------------------------------------------------------------
// Returns { result, notifications }. An answer that comes too late (F37) expires the request on the spot: the passenger is told, and the driver
// gets 409 REQUEST_EXPIRED. That is the one place a service tells people itself, because the request fails.
async function accept(deps, driverId, bookingId, now) {
  const first = await ownedBooking(deps.pool, driverId, bookingId);
  if (first.status !== 'pending') throw notPending(first);

  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const v = await ownedBooking(conn, driverId, bookingId);
    if (v.status === 'pending' && now.getTime() >= expiresAt(v).getTime()) {
      return { expired: (await bookingRepo.expireOne(conn, bookingId, now)) === 1, v };
    }
    // BookingError RIDE_FULL and NOT_PENDING become 409 in the error handler.
    const r = await bookingRepo.accept(conn, bookingId, now);
    const ids = [...r.rejectedIds, ...r.cancelledIds];
    const [others] = ids.length ? await conn.query('SELECT id, passenger_id, ride_id FROM booking WHERE id IN (?)', [ids]) : [[]];
    const info = Object.fromEntries(others.map(o => [o.id, { passengerId: o.passenger_id, rideId: o.ride_id }]));
    return { expired: false, v, r, info };
  }));

  if (done.expired) {
    deps.notifier.dispatch([
      { to: 'user', userId: done.v.passenger_id, type: 'BOOKING_EXPIRED', params: { bookingId, rideId: done.v.ride_id } },
      updated(done.v.passenger_id, bookingId, 'expired'),
    ]);
    throw new AppError('REQUEST_EXPIRED', 'This request expired before it was answered.');
  }
  if (!done.r) throw new AppError('NOT_PENDING', 'This request was already answered.'); // expired by someone else at the same moment

  const { r, info, v } = done;
  const [rows] = await deps.pool.query('SELECT id, status, seats_available FROM ride WHERE id = ?', [r.rideId]);
  const notifications = [
    { to: 'user', userId: v.passenger_id, type: 'BOOKING_ACCEPTED', params: { bookingId, rideId: r.rideId } },
    updated(v.passenger_id, bookingId, 'accepted'),
    rideUpdated(driverId, rows[0]),
  ];
  for (const id of r.rejectedIds) {
    notifications.push({ to: 'user', userId: info[id].passengerId, type: 'BOOKING_REJECTED', params: { bookingId: id, rideId: info[id].rideId, reason: 'RIDE_FULL' } }, updated(info[id].passengerId, id, 'rejected'));
  }
  for (const id of r.cancelledIds) {
    notifications.push({ to: 'user', userId: info[id].passengerId, type: 'BOOKING_CANCELLED_OVERLAP', params: { bookingId: id, rideId: info[id].rideId } }, updated(info[id].passengerId, id, 'cancelled'));
  }
  const [booking] = await driverViews(deps.pool, [await bookingRepo.findWithRide(deps.pool, bookingId)]);
  return { result: { booking, rideFull: r.rideFull, autoRejectedIds: r.rejectedIds, cancelledOverlapIds: r.cancelledIds }, notifications };
}

// ---------------------------------------------------------------------------------------------------------------------
// Reject (UC-14 step 5, F14)
// ---------------------------------------------------------------------------------------------------------------------
async function reject(deps, driverId, bookingId, reasonCode, now) {
  const v = await ownedBooking(deps.pool, driverId, bookingId);
  if (v.status !== 'pending') throw notPending(v);
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, conn => bookingRepo.reject(conn, bookingId, reasonCode, now))); // locks the ride, releases the hold
  if (done !== 1) throw new AppError('NOT_PENDING', 'This request was already answered.');
  const [booking] = await driverViews(deps.pool, [await bookingRepo.findWithRide(deps.pool, bookingId)]);
  return {
    result: booking,
    notifications: [{ to: 'user', userId: v.passenger_id, type: 'BOOKING_REJECTED', params: { bookingId, rideId: v.ride_id, reason: reasonCode } }, updated(v.passenger_id, bookingId, 'rejected')],
  };
}

module.exports = { listRequests, listBookings, accept, reject };
