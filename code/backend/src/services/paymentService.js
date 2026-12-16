// Paying after the trip, cash confirmations and disputes, ratings (UC-05, UC-06, UC-08, UC-09, FR09, FR12, FR17, FR19, F11).
// Every change is one transaction that locks the RIDE first, then the booking (LOCK ORDER: ride -> booking -> user, db/bookingRepo.js), and returns
// the notifications for the controller. The money itself is in services/payments.js and the repositories.
const { AppError } = require('../lib/errors');
const { fromCents, toCents } = require('../db/money');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const bookingRepo = require('../db/bookingRepo');
const paymentRepo = require('../db/paymentRepo');
const ratingRepo = require('../db/ratingRepo');
const walletRepo = require('../db/walletRepo');
const EVENTS = require('../sockets/events');
const { photoUrl } = require('../serializers/user');
const { iso } = require('../lib/serialize');
const { toBooking } = require('../serializers/booking');
const payments = require('./payments');

const notFound = () => new AppError('NOT_FOUND', 'Booking not found.');
const D = walletRepo.DEPOSIT_CENTS;

const updated = (userId, bookingId, paymentStatus) => ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status: 'completed', paymentStatus } });

// The booking as the caller sees it: the passenger's view, or the driver's.
async function viewFor(conn, bookingId, userId) {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  if (v.passenger_id === userId) return toBooking(v, { ratings: await ratingRepo.driverSummaries(conn, [v.driver.id]) });
  const ratings = await ratingRepo.passengerSummaries(conn, [v.passenger_id]);
  return toBooking(v, { viewer: 'driver', passengerRating: ratings[v.passenger_id] });
}

// The booking and who is who, or 404 for anyone who is neither its passenger nor its ride's driver.
async function party(conn, userId, bookingId, { only } = {}) {
  const b = await bookingRepo.findWithRide(conn, bookingId);
  if (!b) throw notFound();
  const role = b.passenger_id === userId ? 'passenger' : b.driver.id === userId ? 'driver' : null;
  if (!role || (only && role !== only)) throw notFound();
  return { b, role };
}

// A paid trip: both people are told, and both may rate it.
function paidNotifications(b) {
  const fare = fromCents(toCents(String(b.fare))), params = { bookingId: b.id, rideId: b.ride_id, fare };
  return [
    { to: 'user', userId: b.passenger_id, type: 'FARE_PAID', params }, { to: 'user', userId: b.driver.id, type: 'FARE_PAID', params },
    { to: 'user', userId: b.passenger_id, type: 'RATE_TRIP', params: { bookingId: b.id, rideId: b.ride_id } }, { to: 'user', userId: b.driver.id, type: 'RATE_TRIP', params: { bookingId: b.id, rideId: b.ride_id } },
    updated(b.passenger_id, b.id, 'paid'), updated(b.driver.id, b.id, 'paid'),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// The wallet fare that was left unpaid because the balance was too low (UC-05 5a.1): the passenger pays now, after a top-up.
// ---------------------------------------------------------------------------------------------------------------------
async function payNow(deps, passengerId, bookingId, now) {
  const { b } = await party(deps.pool, passengerId, bookingId, { only: 'passenger' });
  await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    await bookingRepo.lockRideOf(conn, bookingId);
    const r = await payments.payWalletBooking(conn, { bookingId, now });
    if (!r) throw new AppError('NOT_PAYABLE', 'There is nothing to pay for this booking.', { status: b.status, paymentStatus: b.payment_status });
    if (!r.paid) {
      const bal = await walletRepo.getBalances(conn, passengerId);
      throw new AppError('INSUFFICIENT_BALANCE', `Top up your wallet to pay the ${fromCents(toCents(String(b.fare)))} JOD fare.`, { fare: fromCents(toCents(String(b.fare))), available: fromCents(bal.availableCents + D) });
    }
  }));
  const fresh = await bookingRepo.findWithRide(deps.pool, bookingId);
  return { result: await viewFor(deps.pool, bookingId, passengerId), notifications: paidNotifications(fresh) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cash (UC-06): the passenger says they paid, the driver says they were paid. Both confirmations make it paid and release the deposit.
// ---------------------------------------------------------------------------------------------------------------------
async function confirmCash(deps, userId, bookingId, now) {
  const { b, role } = await party(deps.pool, userId, bookingId);
  const out = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    await bookingRepo.lockRideOf(conn, bookingId);
    const r = role === 'passenger' ? await paymentRepo.confirmCashByPassenger(conn, bookingId, now) : await paymentRepo.confirmCashByDriver(conn, bookingId, now);
    if (r.changed !== 1) throw new AppError('CASH_CONFIRM_NOT_ALLOWED', 'This cash payment cannot be confirmed (it is not an open cash payment, or you already confirmed it).', { status: b.status, paymentStatus: b.payment_status });
    return r;
  }));
  const fresh = await bookingRepo.findWithRide(deps.pool, bookingId);
  const fare = fromCents(toCents(String(fresh.fare)));
  const notifications = [];
  if (out.paid) notifications.push(...paidNotifications(fresh));
  else if (role === 'passenger') notifications.push({ to: 'user', userId: fresh.driver.id, type: 'CASH_CONFIRM_REQUEST', params: { bookingId, rideId: fresh.ride_id, fare } });
  return { result: { booking: await viewFor(deps.pool, bookingId, userId), paid: out.paid }, notifications };
}

// The passenger confirmed but the driver says the money never arrived (FR17 exception 1): a dispute and a Support ticket. The deposit stays held (D11).
async function reportUnpaid(deps, driverId, bookingId, now) {
  const { b } = await party(deps.pool, driverId, bookingId, { only: 'driver' });
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    await bookingRepo.lockRideOf(conn, bookingId);
    const [[cur]] = await conn.query(
      'SELECT status, payment_method, payment_status, passenger_cash_confirmed_at AS pc FROM booking WHERE id = ? FOR UPDATE', [bookingId]);
    if (cur.status !== 'completed' || cur.payment_method !== 'cash' || cur.payment_status !== 'unpaid' || !cur.pc) {
      throw new AppError('PASSENGER_NOT_CONFIRMED', 'You can report non-payment only after the passenger confirmed the cash payment.', { paymentStatus: cur.payment_status });
    }
    const r = await payments.disputeCash(conn, { bookingId, now });
    if (!r.disputed) throw new AppError('PASSENGER_NOT_CONFIRMED', 'This payment cannot be disputed.');
    return r;
  }));
  const params = { bookingId, rideId: b.ride_id };
  return {
    result: { booking: await viewFor(deps.pool, bookingId, driverId), ticketId: done.ticketId },
    notifications: [
      { to: 'user', userId: b.passenger_id, type: 'PAYMENT_DISPUTED', params }, { to: 'user', userId: driverId, type: 'PAYMENT_DISPUTED', params },
      updated(b.passenger_id, bookingId, 'disputed'), updated(driverId, bookingId, 'disputed'),
      { to: 'admins', roles: ['support'], event: EVENTS.ADMIN_TICKET, payload: { ticketId: done.ticketId, category: 'cash_dispute' } },
    ],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ratings (UC-09, FR12, FR19): once, after the trip is paid; never edited.
// ---------------------------------------------------------------------------------------------------------------------
async function rate(deps, userId, bookingId, { rating, review }) {
  const { role } = await party(deps.pool, userId, bookingId);
  const changed = await withTransaction(deps.pool, conn => (role === 'passenger' ? ratingRepo.rateDriver(conn, bookingId, rating, review) : ratingRepo.ratePassenger(conn, bookingId, rating, review)));
  if (changed !== 1) throw new AppError('RATING_NOT_ALLOWED', 'Ratings are allowed once, after the trip is paid.');
  return { bookingId, rating, review: review ?? null };
}

// The trips the user may still rate, newest first.
async function pending(deps, userId, { limit, offset }) {
  const rows = await ratingRepo.pendingForUser(deps.pool, userId, { limit, offset });
  return rows.map(r => ({ bookingId: r.bookingId, role: r.role, otherUser: { id: r.otherUser.id, fullName: r.otherUser.fullName, photoUrl: photoUrl({ id: r.otherUser.id, photo_path: r.otherUser.photoPath }) }, completedAt: iso(r.completedAt) }));
}

module.exports = { paidNotifications, payNow, confirmCash, reportUnpaid, rate, pending };
