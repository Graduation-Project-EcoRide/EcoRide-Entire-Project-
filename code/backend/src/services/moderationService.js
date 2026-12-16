// Support's account and ride controls (UC-16, FR02, F5, F8, O11): suspend, ban and reinstate a user, force-cancel a ride (even one in progress), and the
// read side that goes with them (user search, a user's file, a ride with all its bookings).
//
// LOCK ORDER (db/bookingRepo.js): ride -> booking -> user. A suspension touches rides, bookings and the user, so it locks them in that order: the driver
// profile first (the same first lock as creating a ride), then the rides involved in id order, then the user row, then the bookings. A booking that
// changed after the rides were chosen can still make two transactions wait for each other; MySQL aborts one of them (error 1213) and the whole step is
// run once more (db/tx.js retryOnDeadlock). Every change is one transaction with its audit row; people are told only after it commits.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { fromCents } = require('../db/money');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const userRepo = require('../db/userRepo');
const driverRepo = require('../db/driverRepo');
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const walletRepo = require('../db/walletRepo');
const ratingRepo = require('../db/ratingRepo');
const auditRepo = require('../db/auditRepo');
const EVENTS = require('../sockets/events');
const { cancelUpcomingRidesOfDriver } = require('./suspension');
const { loadMe } = require('./authService');
const { toDriver } = require('../serializers/user');
const { toBooking } = require('../serializers/booking');
const { toDriverRide, toRideSummary } = require('../serializers/ride');
const { toTransaction } = require('../serializers/wallet');

const D = walletRepo.DEPOSIT_CENTS;
const WORKING = ['open', 'on_hold', 'escalated'];
const audit = (conn, adminId, action, targetType, targetId, reason, now) => auditRepo.record(conn, { adminId, action, targetType, targetId, reason: String(reason).slice(0, 500), now });
const notFound = what => new AppError('NOT_FOUND', `${what} not found.`);
const bookingUpdated = (userId, bookingId, status) => ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus: null } });

// ---------------------------------------------------------------------------------------------------------------------
// Reading: the list, one user's file, one ride
// ---------------------------------------------------------------------------------------------------------------------
async function listUsers(deps, filters) {
  const rows = await userRepo.search(deps.pool, filters);
  return rows.map(u => ({
    id: u.id, fullName: u.full_name, phone: u.phone, status: u.status, isDriver: u.driver_status !== null, driverStatus: u.driver_status,
    balance: fromCents(Math.round(Number(u.wallet_balance) * 100)), createdAt: iso(u.created_at),
  }));
}

const ticketBrief = t => ({ id: t.id, category: t.category, priority: t.priority, status: t.status, createdAt: iso(t.created_at) });

// UC-16: the user, the driver role, the latest bookings, rides and ledger rows, the open tickets and the open flags (system_review tickets).
async function getUser(deps, userId) {
  const row = await userRepo.findById(deps.pool, userId);
  if (!row) throw notFound('User');
  const [profile, me, bookings, rides, txs, [tickets]] = await Promise.all([
    driverRepo.findByUserId(deps.pool, userId),
    loadMe(deps.pool, row),
    bookingRepo.listViewForPassenger(deps.pool, userId, { bucket: 'all', limit: 20 }),
    rideRepo.listByDriver(deps.pool, userId, { limit: 20 }),
    walletRepo.listForUser(deps.pool, userId, { limit: 20 }),
    deps.pool.query(`SELECT id, category, priority, status, created_at FROM support_ticket WHERE user_id = ? AND status IN (?) ORDER BY id DESC`, [userId, WORKING]),
  ]);
  const ratings = await ratingRepo.driverSummaries(deps.pool, bookings.map(b => b.driver.id));
  return {
    user: { ...me, failedLogins: row.failed_logins },
    driverProfile: toDriver(profile),
    recentBookings: bookings.map(b => toBooking(b, { ratings })),
    recentRides: rides.map(toRideSummary),
    recentTransactions: txs.map(toTransaction),
    openTickets: tickets.map(ticketBrief),
    flags: tickets.filter(t => t.category === 'system_review').map(ticketBrief),
  };
}

// The ride in the driver's view and every booking of it (what Support needs before it force-cancels).
async function getRide(deps, rideId) {
  const ride = await rideRepo.findById(deps.pool, rideId);
  if (!ride) throw notFound('Ride');
  const views = await bookingRepo.listViewForRide(deps.pool, rideId);
  const ratings = await ratingRepo.passengerSummaries(deps.pool, views.map(v => v.passenger_id));
  return {
    ride: toDriverRide(ride, await rideRepo.countBookings(deps.pool, rideId)),
    bookings: views.map(v => toBooking(v, { viewer: 'driver', passengerRating: ratings[v.passenger_id] })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suspend and ban
// ---------------------------------------------------------------------------------------------------------------------

// Cancels everything the user has in flight and moves them to `newStatus`. `from` lists the statuses it may start from.
async function restrict(deps, adminId, userId, { newStatus, from, action, reason }, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    // 1. the driver profile (the first lock of creating a ride), 2. the rides involved in id order
    await conn.query('SELECT user_id FROM driver_profile WHERE user_id = ? FOR UPDATE', [userId]);
    const [mine] = await conn.query("SELECT DISTINCT ride_id FROM booking WHERE passenger_id = ? AND status IN ('pending','accepted')", [userId]);
    const [driven] = await conn.query("SELECT id FROM ride WHERE driver_id = ? AND status IN ('available','full')", [userId]);
    const rideIds = [...new Set([...mine.map(r => r.ride_id), ...driven.map(r => r.id)])].sort((a, b) => a - b);
    if (rideIds.length) await conn.query('SELECT id FROM ride WHERE id IN (?) ORDER BY id FOR UPDATE', [rideIds]);

    // 3. the user, and the state check
    const [users] = await conn.query('SELECT id, status FROM `user` WHERE id = ? FOR UPDATE', [userId]);
    if (!users.length || users[0].status === 'deleted') throw notFound('User');
    if (!from.includes(users[0].status)) throw new AppError('INVALID_ACCOUNT_STATE', `The account is ${users[0].status}, so it cannot be ${newStatus}.`, { status: users[0].status });
    await userRepo.setStatus(conn, userId, newStatus); // also ends every session (token_version + 1)

    // 4. the driver's own unstarted rides: cancelled by the system with full refunds (O11); a ride in progress may finish
    const asDriver = await cancelUpcomingRidesOfDriver(conn, userId, now);
    // 5. the user's own bookings: pending and accepted ones are cancelled by the system and the deposit comes back; one that is on board is left alone
    const [bookings] = await conn.query("SELECT b.id, b.ride_id, b.status, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.passenger_id = ? AND b.status IN ('pending','accepted') ORDER BY b.id FOR UPDATE OF b", [userId]);
    const own = [];
    for (const b of bookings) {
      if (b.status === 'pending') {
        if ((await bookingRepo.cancelPending(conn, b.id, 'system', 'ACCOUNT_SUSPENDED', now)) === 1) own.push({ ...b, wasAccepted: false });
      } else if ((await bookingRepo.cancelAccepted(conn, b.id, 'system', 'ACCOUNT_SUSPENDED', now)) === 1) {
        await walletRepo.release(conn, userId, D);
        own.push({ ...b, wasAccepted: true });
      }
    }
    await audit(conn, adminId, action, 'user', userId, reason, now);
    return { asDriver, own };
  }));

  const notifications = [
    { to: 'user', userId, type: newStatus === 'banned' ? 'ACCOUNT_BANNED' : 'ACCOUNT_SUSPENDED', params: { reason } },
    { to: 'disconnect', userId }, // their sessions ended; the push above is sent first
  ];
  for (const n of done.asDriver.notifications) {
    notifications.push({ to: 'user', userId: n.userId, type: n.type, params: { bookingId: n.bookingId, rideId: n.rideId } }, bookingUpdated(n.userId, n.bookingId, 'cancelled'));
  }
  for (const b of done.own.filter(x => x.wasAccepted)) { // a pending request is no news to the driver; an accepted booking was
    notifications.push({ to: 'user', userId: b.driver_id, type: 'BOOKING_CANCELLED_BY_SYSTEM', params: { bookingId: b.id, rideId: b.ride_id } });
  }
  const row = await userRepo.findById(deps.pool, userId);
  return {
    result: {
      user: await loadMe(deps.pool, row),
      cancelledRideIds: done.asDriver.rides.map(r => r.rideId),
      cancelledBookingIds: [...done.asDriver.rides.flatMap(r => r.bookingIds), ...done.own.map(b => b.id)],
    },
    notifications,
  };
}

const suspend = (deps, adminId, userId, reason, now) => restrict(deps, adminId, userId, { newStatus: 'suspended', from: ['active'], action: 'suspend_user', reason }, now);
// A ban may also follow a suspension. The wallet is frozen by the status alone (hold and withdrawal need an active user); Finance pays out later (F9).
const ban = (deps, adminId, userId, reason, now) => restrict(deps, adminId, userId, { newStatus: 'banned', from: ['active', 'suspended'], action: 'ban_user', reason }, now);

// Only a suspended account comes back; a ban is permanent. The driver role is not touched: after a re-verification suspension it still needs a renewal.
async function reinstate(deps, adminId, userId, reason, now) {
  await withTransaction(deps.pool, async conn => {
    const [users] = await conn.query('SELECT status FROM `user` WHERE id = ? FOR UPDATE', [userId]);
    if (!users.length || users[0].status === 'deleted') throw notFound('User');
    if (users[0].status === 'banned') throw new AppError('BAN_IS_PERMANENT', 'A banned account cannot be reinstated.');
    if (users[0].status !== 'suspended') throw new AppError('INVALID_ACCOUNT_STATE', `The account is ${users[0].status}, not suspended.`, { status: users[0].status });
    await userRepo.setStatus(conn, userId, 'active');
    await audit(conn, adminId, 'reinstate_user', 'user', userId, reason, now);
  });
  return { result: { user: await loadMe(deps.pool, await userRepo.findById(deps.pool, userId)) }, notifications: [{ to: 'user', userId, type: 'ACCOUNT_REINSTATED', params: {} }] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Force-cancel a ride (F5)
// ---------------------------------------------------------------------------------------------------------------------

// Any ride that has not ended, in progress included. Support cancels it: every deposit comes back, nothing is charged (no fare, no commission, no
// compensation) and it is not a late cancellation by the driver.
async function forceCancelRide(deps, adminId, rideId, reason, now) {
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query('SELECT driver_id, status FROM ride WHERE id = ? FOR UPDATE', [rideId]); // ride first
    if (!rows.length) throw notFound('Ride');
    const { driver_id: driverId, status } = rows[0];
    if (['available', 'full'].includes(status)) await rideRepo.cancel(conn, rideId, 'support', reason.slice(0, 100), now);
    else if (status === 'in_progress') await rideRepo.cancelInProgress(conn, rideId, reason.slice(0, 100), now);
    else throw new AppError('RIDE_NOT_CANCELLABLE', 'This ride has already ended or was cancelled.', { status });

    const [bookings] = await conn.query("SELECT id, passenger_id, status FROM booking WHERE ride_id = ? AND status IN ('pending','accepted','on_board') ORDER BY id FOR UPDATE", [rideId]);
    const cancelled = [];
    for (const b of bookings) {
      let changed;
      if (b.status === 'pending') changed = (await bookingRepo.cancelPending(conn, b.id, 'support', 'SUPPORT_CANCELLED', now)) === 1; // releases the hold itself
      else if (b.status === 'accepted') changed = (await bookingRepo.cancelAccepted(conn, b.id, 'support', 'SUPPORT_CANCELLED', now)) === 1;
      else changed = (await bookingRepo.cancelOnBoard(conn, b.id, 'support', 'SUPPORT_CANCELLED', now)) === 1;
      if (!changed) continue;
      if (b.status !== 'pending') await walletRepo.release(conn, b.passenger_id, D);
      cancelled.push({ id: b.id, passengerId: b.passenger_id });
    }
    await audit(conn, adminId, 'force_cancel_ride', 'ride', rideId, reason, now);
    return { driverId, wasInProgress: status === 'in_progress', cancelled };
  }));

  if (done.wasInProgress) deps.tracker.end(rideId);
  const ride = await rideRepo.findById(deps.pool, rideId);
  const payload = { rideId, status: ride.status, seatsAvailable: ride.seats_available };
  const notifications = [{ to: 'user', userId: done.driverId, type: 'RIDE_CANCELLED_BY_SUPPORT', params: { rideId } }];
  for (const b of done.cancelled) {
    notifications.push({ to: 'user', userId: b.passengerId, type: 'RIDE_CANCELLED_BY_SUPPORT', params: { bookingId: b.id, rideId } }, bookingUpdated(b.passengerId, b.id, 'cancelled'));
  }
  notifications.push({ to: 'room', room: `ride:${rideId}`, event: EVENTS.RIDE_UPDATED, payload }, { to: 'room', room: `user:${done.driverId}`, event: EVENTS.RIDE_UPDATED, payload });
  return {
    result: { ride: toDriverRide(ride, await rideRepo.countBookings(deps.pool, rideId)), cancelledBookingIds: done.cancelled.map(b => b.id) },
    notifications,
  };
}

module.exports = { listUsers, getUser, getRide, suspend, ban, reinstate, forceCancelRide };
