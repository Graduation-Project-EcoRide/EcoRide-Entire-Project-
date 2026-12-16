// Booking requests and the passenger's booking lists (UC-03 up to Pending, UC-04 step 3, FR08, FR09, FR15, F6, F47).
// LOCK ORDER: ride -> booking -> user (see the header of db/bookingRepo.js). A request locks the ride row first, which makes two requests
// on the same ride run one after the other (per-ride limit, duplicate check), and then the passenger's row, which does the same for two
// requests of one passenger on different rides (per-passenger limit, overlap, balance).
const { AppError } = require('../lib/errors');
const { formatAmman } = require('../lib/time');
const { toCents, fromCents } = require('../db/money');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const bookingRepo = require('../db/bookingRepo');
const rideRepo = require('../db/rideRepo');
const paymentRepo = require('../db/paymentRepo');
const walletRepo = require('../db/walletRepo');
const settingRepo = require('../db/settingRepo');
const userRepo = require('../db/userRepo');
const ratingRepo = require('../db/ratingRepo');
const EVENTS = require('../sockets/events');
const { parseLineWkt } = require('../db/geo');
const { matchRoute } = require('./matching');
const { toBooking } = require('../serializers/booking');
const { SEARCH_MIN_LEAD_MIN, MAX_PENDING_PER_PASSENGER, MAX_PENDING_PER_RIDE } = require('../config/rules');

const MIN = 60 * 1000;
const D = walletRepo.DEPOSIT_CENTS;
const LIVE = ['pending', 'accepted', 'on_board'];
const round2 = n => Math.round(n * 100) / 100;
const notFound = () => new AppError('NOT_FOUND', 'Booking not found.');

// The view of one booking for the passenger (ratings of the driver in one query).
async function passengerView(conn, bookingId) {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  const ratings = await ratingRepo.driverSummaries(conn, [v.driver.id]);
  return toBooking(v, { ratings });
}

const updated = (userId, bookingId, status, paymentStatus = null) =>
  ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus } });

// ---------------------------------------------------------------------------------------------------------------------
// Request a seat (UC-03)
// ---------------------------------------------------------------------------------------------------------------------
// body: { rideId, pickup: place, dropoff: place, paymentMethod }. Returns { booking, notifications }.
async function requestBooking(deps, passengerId, body, now) {
  const pickup = [body.pickup.lng, body.pickup.lat], dropoff = [body.dropoff.lng, body.dropoff.lat];
  // A driver's accept cancels this passenger's overlapping pending requests on other rides and can meet this request in a lock cycle
  // (MySQL error 1213); the whole transaction is then run once more.
  const bookingId = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query(
      "SELECT id, driver_id, status, departure_at, est_duration_min, ST_AsText(route, 'axis-order=long-lat') AS route_wkt FROM ride WHERE id = ? FOR UPDATE", [body.rideId]);
    if (!rows.length) throw new AppError('NOT_FOUND', 'Ride not found.');
    const ride = rows[0];
    if (ride.status !== 'available') throw new AppError('RIDE_NOT_AVAILABLE', 'This ride is no longer available.');
    if (ride.driver_id === passengerId) throw new AppError('OWN_RIDE', 'You cannot book your own ride.');
    const departure = new Date(ride.departure_at);
    if (departure.getTime() < now.getTime() + SEARCH_MIN_LEAD_MIN * MIN) {
      throw new AppError('DEPARTURE_TOO_SOON', 'This ride leaves in less than 60 minutes and can no longer be booked.');
    }
    // The passenger's row is locked NOW, before any plain read in this transaction. Two requests of one passenger on DIFFERENT rides
    // then run one after the other, and the second one's reads (InnoDB takes its snapshot at the first plain read) see the first one's
    // booking, so the limit of 3 pending requests cannot be raced. Order ride -> user is the documented lock order; the booking row
    // inserted below is new, so no other transaction can hold it.
    const [[user]] = await conn.query('SELECT wallet_balance FROM `user` WHERE id = ? FOR UPDATE', [passengerId]);
    const [dup] = await conn.query('SELECT 1 FROM booking WHERE ride_id = ? AND passenger_id = ? AND status IN (?) LIMIT 1', [ride.id, passengerId, LIVE]);
    if (dup.length) throw new AppError('ALREADY_REQUESTED', 'You already have a booking on this ride.');

    const radiusM = Math.round(Number(await settingRepo.get(conn, 'match_radius_km')) * 1000);
    const match = matchRoute(parseLineWkt(ride.route_wkt), pickup, dropoff, radiusM);
    if (!match.matched) throw new AppError('ROUTE_DOES_NOT_MATCH', 'This ride does not pass close enough to your pickup and drop-off.', { pickupDistanceM: Math.round(match.pickupDistanceM), dropoffDistanceM: Math.round(match.dropoffDistanceM), radiusM });
    const plannedKm = Math.max(round2(match.segmentKm), 0.01); // F6: no OSRM call, a segment is never 0

    if ((await bookingRepo.countPendingByPassenger(conn, passengerId)) >= MAX_PENDING_PER_PASSENGER) {
      throw new AppError('TOO_MANY_PENDING_REQUESTS', `You can have at most ${MAX_PENDING_PER_PASSENGER} requests waiting for an answer.`, { max: MAX_PENDING_PER_PASSENGER });
    }
    if ((await bookingRepo.countPendingByRide(conn, ride.id)) >= MAX_PENDING_PER_RIDE) {
      throw new AppError('RIDE_PENDING_LIMIT', 'This ride has too many requests waiting. Try another ride.', { max: MAX_PENDING_PER_RIDE });
    }
    const { from, to } = rideRepo.windowFor(departure, ride.est_duration_min);
    if (await rideRepo.userHasOverlap(conn, passengerId, from, to)) {
      throw new AppError('SCHEDULE_OVERLAP', 'This ride overlaps another ride or booking of yours.');
    }

    // The balance was read under the lock above, so it cannot change between the check and the hold.
    if (toCents(user.wallet_balance) < 0) throw new AppError('NEGATIVE_BALANCE', 'Top up your wallet to clear your negative balance first.');
    if (!(await walletRepo.hold(conn, passengerId, D))) {
      throw new AppError('INSUFFICIENT_BALANCE', `Top up your wallet: ${fromCents(D)} JOD is held for each request.`, { deposit: fromCents(D) });
    }

    let id;
    try {
      id = await bookingRepo.createPending(conn, {
        rideId: ride.id, passengerId, pickup: { address: body.pickup.address, coord: pickup }, dropoff: { address: body.dropoff.address, coord: dropoff },
        plannedKm, paymentMethod: body.paymentMethod, now,
      });
    } catch (err) {
      if (err.code === 'CONFLICT') throw new AppError('ALREADY_REQUESTED', 'You already have a booking on this ride.');
      throw err;
    }
    if (id === null) throw new AppError('RIDE_NOT_AVAILABLE', 'This ride is no longer available.');
    return id;
  }));

  const [booking, passenger, ride] = await Promise.all([passengerView(deps.pool, bookingId), userRepo.findById(deps.pool, passengerId), rideRepo.findById(deps.pool, body.rideId)]);
  const notifications = [
    { to: 'user', userId: ride.driver_id, type: 'BOOKING_REQUEST_RECEIVED', params: { bookingId, rideId: ride.id, passengerName: passenger.full_name, departure: formatAmman(new Date(ride.departure_at)) } },
    updated(ride.driver_id, bookingId, 'pending'),
  ];
  return { booking, notifications };
}

// ---------------------------------------------------------------------------------------------------------------------
// Payment method (FR09)
// ---------------------------------------------------------------------------------------------------------------------
async function changePaymentMethod(deps, passengerId, bookingId, paymentMethod) {
  const current = await bookingRepo.findById(deps.pool, bookingId);
  if (!current || current.passenger_id !== passengerId) throw notFound();
  const changed = await withTransaction(deps.pool, conn => paymentRepo.changePaymentMethod(conn, bookingId, paymentMethod));
  if (changed !== 1) throw new AppError('PAYMENT_METHOD_LOCKED', 'The payment method can no longer be changed for this booking.');
  return passengerView(deps.pool, bookingId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------------
async function listMine(deps, passengerId, { bucket, limit, offset }) {
  const rows = await bookingRepo.listViewForPassenger(deps.pool, passengerId, { bucket, limit, offset });
  const ratings = await ratingRepo.driverSummaries(deps.pool, rows.map(r => r.driver.id));
  return rows.map(v => toBooking(v, { ratings }));
}

// The passenger who owns the booking, or the ride's driver. Anyone else gets 404 (not 403: the id is not confirmed to exist).
async function getBooking(deps, userId, bookingId) {
  const v = await bookingRepo.findWithRide(deps.pool, bookingId);
  if (!v) throw notFound();
  if (v.passenger_id === userId) return toBooking(v, { ratings: await ratingRepo.driverSummaries(deps.pool, [v.driver.id]) });
  if (v.driver.id === userId) {
    const summary = await ratingRepo.ratingSummary(deps.pool, v.passenger_id);
    return toBooking(v, { viewer: 'driver', passengerRating: summary.asPassenger });
  }
  throw notFound();
}

module.exports = { requestBooking, changePaymentMethod, listMine, getBooking };
