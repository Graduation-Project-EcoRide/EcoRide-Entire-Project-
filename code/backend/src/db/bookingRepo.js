// Bookings and the passenger's trip progress (FR08, FR10, FR15, FR16, FR18, FR20, FR22, UC-03/04/14/24/26).
//
// Every transition is a conditional UPDATE whose WHERE names the allowed "from" states, so a forbidden event affects 0 rows.
// Run these inside withTransaction. Holds (the 1.00 deposit): a request holds D when it is created (walletRepo.hold, by the caller);
// the functions here that END a pending request (accept's auto-rejects, reject, cancelPending, expirePending) release that hold
// themselves, so a booking and its hold can never get out of step. Functions that end an ACCEPTED booking (cancelAccepted,
// markNoShow, markDroppedOff) do not touch money: what happens to the deposit depends on the situation and is decided by the
// service with walletRepo (free cancel -> release, late cancel / no-show -> forfeit, driver cancel -> compensation).
const { GEO_IN, pointOut, pointWkt } = require('./geo');
const { mapErrors } = require('./errors');
const { fromCents } = require('./money');
const walletRepo = require('./walletRepo');
const { NO_SHOW_WAIT_MIN, ARRIVED_RADIUS_M, REQUEST_EXPIRY_HOURS, REQUEST_EXPIRY_BEFORE_DEP_MIN, DRIVER_FREE_REMOVE_MIN, DRIVER_FREE_CANCEL_HOURS } = require('../config/rules');

// LOCK ORDER (important). Changing a booking's status also needs a lock on its ride row (InnoDB takes it through the foreign key and the
// generated column behind uq_booking_live; changing other columns, like arrived_at, does not). accept() holds the ride and then wants
// bookings, so every function that changes a booking's STATUS must lock the ride FIRST: ride -> booking -> user (wallet).
// Otherwise two transactions can wait for each other and MySQL aborts one with "Deadlock found".
const D = walletRepo.DEPOSIT_CENTS;
const CANCELLERS = ['passenger', 'driver', 'support', 'system'];

class BookingError extends Error {
  constructor(code, message) { super(message || code); this.name = 'BookingError'; this.code = code; }
}

function place(p, what) {
  if (!p || typeof p.address !== 'string' || p.address === '') throw new TypeError(`${what} needs an address`);
  return { address: p.address, wkt: pointWkt(p.coord) };
}
function canceller(by) {
  if (!CANCELLERS.includes(by)) throw new RangeError(`by must be one of ${CANCELLERS.join(', ')}`);
}
// Locks the ride that a booking belongs to (first step of every status change). Returns the ride id, or null if there is no such booking.
// CAREFUL: the first statement here is a PLAIN read, and InnoDB fixes the transaction's snapshot at the first plain read, i.e. BEFORE this waits for the ride
// lock. After this returns, read anything you decide on (the ride's status, a booking's status) with FOR UPDATE: a plain read can show the row as it was
// before the transaction that held the lock committed (found in the review after B26: a removal could act on a ride that had just been started).
async function lockRideOf(conn, bookingId) {
  const [pre] = await conn.query('SELECT ride_id FROM booking WHERE id = ?', [bookingId]);
  if (!pre.length) return null;
  await conn.query('SELECT id FROM ride WHERE id = ? FOR UPDATE', [pre[0].ride_id]);
  return pre[0].ride_id;
}
const kmString = km => fromCents(Math.round(Number(km) * 100));

// ---------------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------------

async function findById(conn, id) {
  const [rows] = await conn.query(
    `SELECT b.*, ${pointOut('b.pickup_point', 'pickup')}, ${pointOut('b.dropoff_point', 'dropoff')}, ${pointOut('b.arrived_point', 'arrived')} FROM booking b WHERE b.id = ?`, [id]);
  if (!rows.length) return null;
  const { pickup_point, dropoff_point, arrived_point, pickup_lng, pickup_lat, dropoff_lng, dropoff_lat, arrived_lng, arrived_lat, ...b } = rows[0];
  return { ...b, pickup: [pickup_lng, pickup_lat], dropoff: [dropoff_lng, dropoff_lat], arrived: arrived_lng === null ? null : [arrived_lng, arrived_lat] };
}

async function listForRide(conn, rideId, { statuses } = {}) {
  const where = ['b.ride_id = ?'], params = [rideId];
  if (statuses && statuses.length) { where.push(`b.status IN (${statuses.map(() => '?').join(', ')})`); params.push(...statuses); }
  const [rows] = await conn.query(
    `SELECT b.id, b.passenger_id, u.full_name, b.pickup_address, b.dropoff_address, b.planned_km, b.payment_method, b.status, b.requested_at, b.accepted_at, b.fare, b.payment_status
     FROM booking b JOIN \`user\` u ON u.id = b.passenger_id WHERE ${where.join(' AND ')} ORDER BY b.requested_at, b.id`, params);
  return rows;
}

async function listForPassenger(conn, passengerId, { statuses, limit = 50, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const where = ['b.passenger_id = ?'], params = [passengerId];
  if (statuses && statuses.length) { where.push(`b.status IN (${statuses.map(() => '?').join(', ')})`); params.push(...statuses); }
  const [rows] = await conn.query(
    `SELECT b.id, b.ride_id, b.pickup_address, b.dropoff_address, b.planned_km, b.payment_method, b.status, b.requested_at, b.accepted_at, b.fare, b.payment_status, r.departure_at, r.driver_id
     FROM booking b JOIN ride r ON r.id = b.ride_id WHERE ${where.join(' AND ')} ORDER BY b.requested_at DESC, b.id DESC LIMIT ? OFFSET ?`, [...params, lim, off]);
  return rows;
}

// A booking with everything a screen needs: its ride, the driver and their vehicle, and the passenger.
const VIEW_SELECT = `
  SELECT b.*, ${pointOut('b.pickup_point', 'pickup')}, ${pointOut('b.dropoff_point', 'dropoff')},
         r.departure_at AS r_departure_at, r.status AS r_status, r.rate_per_km AS r_rate_per_km, r.seats_total AS r_seats_total,
         r.est_duration_min AS r_est_duration_min, r.start_address AS r_start_address, r.end_address AS r_end_address,
         r.driver_id AS r_driver_id, r.vehicle_type AS r_vehicle_type,
         du.full_name AS d_full_name, du.photo_path AS d_photo_path, dp.vehicle_model AS v_model, dp.vehicle_color AS v_color, dp.plate_number AS v_plate,
         pu.full_name AS p_full_name, pu.photo_path AS p_photo_path
  FROM booking b
  JOIN ride r ON r.id = b.ride_id
  JOIN \`user\` du ON du.id = r.driver_id
  JOIN driver_profile dp ON dp.user_id = r.driver_id
  JOIN \`user\` pu ON pu.id = b.passenger_id`;

function shapeView(row) {
  const { pickup_point, dropoff_point, pickup_lng, pickup_lat, dropoff_lng, dropoff_lat, ...x } = row;
  const b = {}, ride = {};
  for (const [k, v] of Object.entries(x)) {
    if (k.startsWith('r_')) ride[k.slice(2)] = v;
    else if (!/^(d_|p_|v_)/.test(k)) b[k] = v;
  }
  return {
    ...b, pickup: [pickup_lng, pickup_lat], dropoff: [dropoff_lng, dropoff_lat], ride,
    driver: { id: ride.driver_id, full_name: x.d_full_name, photo_path: x.d_photo_path },
    vehicle: { model: x.v_model, color: x.v_color, type: ride.vehicle_type, plate_number: x.v_plate },
    passenger: { id: x.passenger_id, full_name: x.p_full_name, photo_path: x.p_photo_path },
  };
}

async function findWithRide(conn, id) {
  const [rows] = await conn.query(`${VIEW_SELECT} WHERE b.id = ?`, [id]);
  return rows.length ? shapeView(rows[0]) : null;
}

// The passenger's bookings with their ride. bucket 'active': pending, accepted, on board, and completed trips not yet settled
// (unpaid or disputed), soonest departure first. 'past': the rest, newest departure first. 'all': everything, newest first.
const ACTIVE_SQL = "(b.status IN ('pending','accepted','on_board') OR (b.status = 'completed' AND b.payment_status IN ('unpaid','disputed')))";
async function listViewForPassenger(conn, passengerId, { bucket = 'all', limit = 20, offset = 0 } = {}) {
  const where = bucket === 'active' ? ` AND ${ACTIVE_SQL}` : bucket === 'past' ? ` AND NOT ${ACTIVE_SQL}` : '';
  const order = bucket === 'active' ? 'r.departure_at ASC, b.id ASC' : 'r.departure_at DESC, b.id DESC';
  const [rows] = await conn.query(
    `${VIEW_SELECT} WHERE b.passenger_id = ?${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [passengerId, Math.min(Math.max(parseInt(limit, 10) || 20, 1), 201), Math.max(parseInt(offset, 10) || 0, 0)]);
  return rows.map(shapeView);
}

// Every booking of a ride (or only those in `statuses`), oldest request first, in the same shape as findWithRide (the driver's list).
async function listViewForRide(conn, rideId, { statuses } = {}) {
  const where = statuses && statuses.length ? ` AND b.status IN (${statuses.map(() => '?').join(', ')})` : '';
  const [rows] = await conn.query(`${VIEW_SELECT} WHERE b.ride_id = ?${where} ORDER BY b.requested_at, b.id`, [rideId, ...(statuses || [])]);
  return rows.map(shapeView);
}

// ---------------------------------------------------------------------------------------------------------------------
// Request checks and creation
// ---------------------------------------------------------------------------------------------------------------------

async function countPendingByPassenger(conn, passengerId) {
  const [rows] = await conn.query("SELECT COUNT(*) AS n FROM booking WHERE passenger_id = ? AND status = 'pending'", [passengerId]);
  return Number(rows[0].n);
}

async function countPendingByRide(conn, rideId) {
  const [rows] = await conn.query("SELECT COUNT(*) AS n FROM booking WHERE ride_id = ? AND status = 'pending'", [rideId]);
  return Number(rows[0].n);
}

// A pending request. Call walletRepo.hold first, in the same transaction. Returns the id, or null when the ride is not available
// or is the passenger's own. A second live request by the same passenger on the same ride gives CONFLICT (uq_booking_live).
async function createPending(conn, { rideId, passengerId, pickup, dropoff, plannedKm, paymentMethod, now }) {
  const p = place(pickup, 'pickup'), d = place(dropoff, 'dropoff');
  const [r] = await mapErrors(() => conn.query(
    `INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, requested_at)
     SELECT r.id, ?, ?, ${GEO_IN}, ?, ${GEO_IN}, ?, ?, 'pending', ? FROM ride r WHERE r.id = ? AND r.status = 'available' AND r.driver_id <> ?`,
    [passengerId, p.address, p.wkt, d.address, d.wkt, kmString(plannedKm), paymentMethod, now, rideId, passengerId]));
  return r.affectedRows === 1 ? r.insertId : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Driver's answer
// ---------------------------------------------------------------------------------------------------------------------

// Accept a pending request. The ride row is locked first (then the booking), so two drivers' accepts cannot deadlock.
//  - No seat left -> BookingError RIDE_FULL. Booking not pending -> BookingError NOT_PENDING.
//  - Takes one seat in a conditional UPDATE; the ride becomes full with the last seat.
//  - If the ride is now full, the other pending requests are rejected (reason RIDE_FULL) and their holds released.
//  - The passenger's other pending requests whose time overlaps this ride are cancelled by the system (OVERLAP_ACCEPTED), holds released.
// The accepted booking keeps its hold: from now on it is the deposit.
// Returns { rideId, rideFull, rejectedIds, cancelledIds }.
async function accept(conn, bookingId, now) {
  const [pre] = await conn.query('SELECT ride_id FROM booking WHERE id = ?', [bookingId]);
  if (!pre.length) throw new BookingError('NOT_FOUND', `Booking ${bookingId} does not exist`);
  const rideId = pre[0].ride_id;

  const [[ride]] = await conn.query('SELECT status, seats_available, departure_at, est_duration_min FROM ride WHERE id = ? FOR UPDATE', [rideId]);
  if (ride.status !== 'available' || ride.seats_available < 1) throw new BookingError('RIDE_FULL', `Ride ${rideId} has no free seat`);
  const [[b]] = await conn.query('SELECT status, passenger_id FROM booking WHERE id = ? FOR UPDATE', [bookingId]);
  if (b.status !== 'pending') throw new BookingError('NOT_PENDING', `Booking ${bookingId} is ${b.status}, not pending`);

  const [seat] = await conn.query(
    "UPDATE ride SET seats_available = seats_available - 1, status = IF(seats_available = 0, 'full', status) WHERE id = ? AND status = 'available' AND seats_available > 0", [rideId]);
  if (seat.affectedRows !== 1) throw new BookingError('RIDE_FULL', `Ride ${rideId} has no free seat`);
  await conn.query("UPDATE booking SET status = 'accepted', accepted_at = ? WHERE id = ? AND status = 'pending'", [now, bookingId]);

  const rejectedIds = [], cancelledIds = [];
  const [[after]] = await conn.query('SELECT status FROM ride WHERE id = ?', [rideId]);
  const rideFull = after.status === 'full';
  if (rideFull) {
    const [others] = await conn.query("SELECT id, passenger_id FROM booking WHERE ride_id = ? AND status = 'pending' AND id <> ? ORDER BY id FOR UPDATE", [rideId, bookingId]);
    for (const o of others) {
      await conn.query("UPDATE booking SET status = 'rejected', reason_code = 'RIDE_FULL' WHERE id = ? AND status = 'pending'", [o.id]);
      await walletRepo.release(conn, o.passenger_id, D);
      rejectedIds.push(o.id);
    }
  }
  const [overlapping] = await conn.query(
    `SELECT b2.id FROM booking b2 JOIN ride r2 ON r2.id = b2.ride_id
     WHERE b2.passenger_id = ? AND b2.status = 'pending' AND b2.id <> ?
       AND r2.departure_at < DATE_ADD(?, INTERVAL ? MINUTE) AND DATE_ADD(r2.departure_at, INTERVAL r2.est_duration_min + 30 MINUTE) > ?
     ORDER BY b2.id FOR UPDATE`,
    [b.passenger_id, bookingId, ride.departure_at, ride.est_duration_min + 30, ride.departure_at]);
  for (const o of overlapping) {
    await conn.query("UPDATE booking SET status = 'cancelled', cancelled_by = 'system', reason_code = 'OVERLAP_ACCEPTED', cancelled_at = ? WHERE id = ? AND status = 'pending'", [now, o.id]);
    await walletRepo.release(conn, b.passenger_id, D);
    cancelledIds.push(o.id);
  }
  return { rideId, rideFull, rejectedIds, cancelledIds };
}

// The driver declines a pending request: rejected with a reason code, hold released. Returns affectedRows (0 = not pending).
async function reject(conn, id, reasonCode, _now) {
  if (await lockRideOf(conn, id) === null) return 0;
  const [rows] = await conn.query("SELECT passenger_id FROM booking WHERE id = ? AND status = 'pending' FOR UPDATE", [id]);
  if (!rows.length) return 0;
  await conn.query("UPDATE booking SET status = 'rejected', reason_code = ? WHERE id = ?", [reasonCode ?? null, id]);
  await walletRepo.release(conn, rows[0].passenger_id, D);
  return 1;
}

// Cancel a request that is still pending (passenger, driver, support or system): hold released. Returns affectedRows.
async function cancelPending(conn, id, by, reason, now) {
  canceller(by);
  if (await lockRideOf(conn, id) === null) return 0;
  const [rows] = await conn.query("SELECT passenger_id FROM booking WHERE id = ? AND status = 'pending' FOR UPDATE", [id]);
  if (!rows.length) return 0;
  await conn.query("UPDATE booking SET status = 'cancelled', cancelled_by = ?, reason_code = ?, cancelled_at = ? WHERE id = ?", [by, reason ?? null, now, id]);
  await walletRepo.release(conn, rows[0].passenger_id, D);
  return 1;
}

// Cancel an accepted booking: the seat goes back to the ride (a full ride becomes available again). The deposit is NOT touched here.
// The ride is locked first, as in accept. Returns affectedRows (0 = not accepted).
async function cancelAccepted(conn, id, by, reason, now) {
  canceller(by);
  const rideId = await lockRideOf(conn, id);
  if (rideId === null) return 0;
  const [r] = await conn.query("UPDATE booking SET status = 'cancelled', cancelled_by = ?, reason_code = ?, cancelled_at = ? WHERE id = ? AND status = 'accepted'", [by, reason ?? null, now, id]);
  if (r.affectedRows !== 1) return 0;
  await conn.query("UPDATE ride SET seats_available = seats_available + 1, status = IF(status = 'full', 'available', status) WHERE id = ? AND seats_available < seats_total", [rideId]);
  return 1;
}

// A passenger who is ON BOARD when Support force-cancels the ride (F5). The ride is locked first, as in cancelAccepted; the seat goes back. The
// deposit is NOT touched here. Returns affectedRows (0 = not on board).
async function cancelOnBoard(conn, id, by, reason, now) {
  canceller(by);
  const rideId = await lockRideOf(conn, id);
  if (rideId === null) return 0;
  const [r] = await conn.query("UPDATE booking SET status = 'cancelled', cancelled_by = ?, reason_code = ?, cancelled_at = ? WHERE id = ? AND status = 'on_board'", [by, reason ?? null, now, id]);
  if (r.affectedRows !== 1) return 0;
  await conn.query("UPDATE ride SET seats_available = seats_available + 1, status = IF(status = 'full', 'available', status) WHERE id = ? AND seats_available < seats_total", [rideId]);
  return 1;
}

// Pending requests that waited 12 hours, or whose ride leaves within 30 minutes (both limits inclusive): expired, holds released.
// Returns the ids.
async function expirePending(conn, now) {
  const due = `b.status = 'pending'
       AND (b.requested_at <= DATE_SUB(?, INTERVAL ${REQUEST_EXPIRY_HOURS} HOUR) OR DATE_SUB(r.departure_at, INTERVAL ${REQUEST_EXPIRY_BEFORE_DEP_MIN} MINUTE) <= ?)`;
  // lock the rides first, in id order (see LOCK ORDER above), then the bookings
  const [candidates] = await conn.query(`SELECT DISTINCT r.id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE ${due} ORDER BY r.id`, [now, now]);
  if (!candidates.length) return [];
  await conn.query('SELECT id FROM ride WHERE id IN (?) ORDER BY id FOR UPDATE', [candidates.map(r => r.id)]);
  const [rows] = await conn.query(
    `SELECT b.id, b.passenger_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE ${due} ORDER BY b.id FOR UPDATE OF b`, [now, now]);
  for (const b of rows) {
    await conn.query("UPDATE booking SET status = 'expired' WHERE id = ? AND status = 'pending'", [b.id]);
    await walletRepo.release(conn, b.passenger_id, D);
  }
  return rows.map(b => b.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// The passenger's trip
// ---------------------------------------------------------------------------------------------------------------------

// Passenger arrives at the pickup: only when accepted, not marked yet, and within 150 m of the pickup point.
async function markArrived(conn, id, point, now) {
  const wkt = pointWkt(point);
  const [r] = await conn.query(
    `UPDATE booking SET arrived_at = ?, arrived_point = ${GEO_IN}
     WHERE id = ? AND status = 'accepted' AND arrived_at IS NULL AND ST_Distance(pickup_point, ${GEO_IN}) <= ${ARRIVED_RADIUS_M}`,
    [now, wkt, id, wkt]);
  return r.affectedRows;
}

// Passenger boards: only an accepted booking that has arrived. Records the GPS kilometre reading.
async function markOnBoard(conn, id, kmAtPickup) {
  if (await lockRideOf(conn, id) === null) return 0;
  const [r] = await conn.query("UPDATE booking SET status = 'on_board', km_at_pickup = ? WHERE id = ? AND status = 'accepted' AND arrived_at IS NOT NULL", [kmAtPickup, id]);
  return r.affectedRows;
}

// No-show: an accepted booking whose passenger arrived at least 10 minutes ago and never boarded. The deposit is forfeited by the service.
async function markNoShow(conn, id, now) {
  if (await lockRideOf(conn, id) === null) return 0;
  const [r] = await conn.query(
    `UPDATE booking SET status = 'no_show' WHERE id = ? AND status = 'accepted' AND arrived_at <= DATE_SUB(?, INTERVAL ${NO_SHOW_WAIT_MIN} MINUTE)`, [id, now]);
  return r.affectedRows;
}

// Passenger dropped off: on_board -> completed, with the fare and payment_status 'unpaid' set in the same statement (so
// chk_booking_completed holds). kmAtDropoff may be null (GPS gap, O5). Only the Phase 11 completion calls this.
async function markDroppedOff(conn, id, { kmAtDropoff, fareCents, now }) {
  if (!Number.isSafeInteger(fareCents) || fareCents < 0) throw new RangeError('fareCents must be a whole number of cents, zero or more');
  if (await lockRideOf(conn, id) === null) return 0;
  const [r] = await mapErrors(() => conn.query(
    "UPDATE booking SET status = 'completed', km_at_dropoff = ?, completed_at = ?, fare = ?, payment_status = 'unpaid' WHERE id = ? AND status = 'on_board'",
    [kmAtDropoff ?? null, now, fromCents(fareCents), id]));
  return r.affectedRows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Driver reliability (FR18)
// ---------------------------------------------------------------------------------------------------------------------

// Late cancellations by a driver since `since` (the flag at 3 in 30 days is applied by the service):
//  - rides the driver cancelled less than 12 hours before departure, and
//  - accepted bookings the driver removed more than 10 minutes after accepting them. The bookings that were cancelled TOGETHER WITH their ride
//    (reason DRIVER_CANCELLED_RIDE) are not counted again: a cancelled ride counts once, as a ride. A removal made earlier on a ride that was cancelled
//    afterwards still counts: it was a separate late cancellation (found by the end-to-end flow of phase B29), and
//  - rides that EXPIRED (never started) with accepted bookings: FR16 exception 1 says the driver is treated as cancelling late. A ride
//    with no accepted bookings expires without penalty. Each expired ride counts once, however many passengers it had.
// Returns { rideIds, bookingIds, expiredRideIds, count }.
async function lateCancellationsByDriver(conn, driverId, since) {
  const [rides] = await conn.query(
    `SELECT id FROM ride WHERE driver_id = ? AND status = 'cancelled' AND cancelled_by = 'driver' AND cancelled_at > ?
       AND cancelled_at > DATE_SUB(departure_at, INTERVAL ${DRIVER_FREE_CANCEL_HOURS} HOUR) ORDER BY id`, [driverId, since]);
  const [bookings] = await conn.query(
    `SELECT b.id FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE r.driver_id = ? AND b.status = 'cancelled' AND b.cancelled_by = 'driver' AND b.accepted_at IS NOT NULL
       AND (b.reason_code IS NULL OR b.reason_code <> 'DRIVER_CANCELLED_RIDE')
       AND b.cancelled_at > ? AND b.cancelled_at > DATE_ADD(b.accepted_at, INTERVAL ${DRIVER_FREE_REMOVE_MIN} MINUTE) ORDER BY b.id`, [driverId, since]);
  const [expired] = await conn.query(
    `SELECT r.id FROM ride r WHERE r.driver_id = ? AND r.status = 'expired'
       AND EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = r.id AND b.status = 'cancelled' AND b.cancelled_by = 'system' AND b.reason_code = 'RIDE_EXPIRED'
                   AND b.accepted_at IS NOT NULL AND b.cancelled_at > ?) ORDER BY r.id`, [driverId, since]);
  return { rideIds: rides.map(r => r.id), bookingIds: bookings.map(b => b.id), expiredRideIds: expired.map(r => r.id), count: rides.length + bookings.length + expired.length };
}

// Drivers who cancelled a ride, removed an accepted passenger, or had a ride expire under accepted passengers, since `since` (candidates for
// the late-cancellation flag).
async function driversWithDriverCancellationsSince(conn, since) {
  const [rows] = await conn.query(
    `SELECT driver_id AS id FROM ride WHERE status = 'cancelled' AND cancelled_by = 'driver' AND cancelled_at > ?
     UNION
     SELECT r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.status = 'cancelled' AND b.cancelled_by = 'driver' AND b.cancelled_at > ?
     UNION
     SELECT r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE r.status = 'expired' AND b.status = 'cancelled' AND b.cancelled_by = 'system' AND b.reason_code = 'RIDE_EXPIRED' AND b.accepted_at IS NOT NULL AND b.cancelled_at > ?
     ORDER BY id`, [since, since, since]);
  return rows.map(r => r.id);
}

// Ids of the passenger's live bookings: pending, accepted or on board (account deletion needs none).
async function liveIdsForPassenger(conn, passengerId) {
  const [rows] = await conn.query("SELECT id FROM booking WHERE passenger_id = ? AND status IN ('pending','accepted','on_board') ORDER BY id", [passengerId]);
  return rows.map(r => r.id);
}

// One pending request whose time has run out, expired on the spot (F37: the driver answered before the hourly job ran). The ride is locked
// first, then the booking; the hold is released. The status is 'expired', not 'cancelled' (FR20). Returns affectedRows (0 = not pending).
async function expireOne(conn, id, _now) {
  if (await lockRideOf(conn, id) === null) return 0;
  const [rows] = await conn.query("SELECT passenger_id FROM booking WHERE id = ? AND status = 'pending' FOR UPDATE", [id]);
  if (!rows.length) return 0;
  await conn.query("UPDATE booking SET status = 'expired' WHERE id = ? AND status = 'pending'", [id]);
  await walletRepo.release(conn, rows[0].passenger_id, D);
  return 1;
}

// An accepted passenger who never boarded when the ride ended (F26): cancelled by the system, the seat counted again. The caller holds the ride
// lock and releases the deposit. Returns affectedRows.
async function cancelAcceptedOnEndedRide(conn, id, now) {
  const [r] = await conn.query(
    "UPDATE booking SET status = 'cancelled', cancelled_by = 'system', reason_code = 'RIDE_ENDED_NOT_BOARDED', cancelled_at = ? WHERE id = ? AND status = 'accepted'", [now, id]);
  if (r.affectedRows !== 1) return 0;
  await conn.query('UPDATE ride SET seats_available = seats_available + 1 WHERE id = (SELECT ride_id FROM booking WHERE id = ?) AND seats_available < seats_total', [id]);
  return 1;
}

// A pending request's planned distance after the ride's route changed (FR24, F38). Only while pending. Returns affectedRows.
async function updatePlannedKm(conn, id, km) {
  const [r] = await conn.query("UPDATE booking SET planned_km = ? WHERE id = ? AND status = 'pending'", [kmString(Math.max(Number(km), 0.01)), id]);
  return r.affectedRows;
}

module.exports = {
  cancelOnBoard, cancelAcceptedOnEndedRide, findWithRide, listViewForPassenger, listViewForRide, expireOne, updatePlannedKm, liveIdsForPassenger, findById, listForRide, listForPassenger, countPendingByPassenger, countPendingByRide, createPending,
  accept, reject, cancelPending, cancelAccepted, expirePending,
  markArrived, markOnBoard, markNoShow, markDroppedOff, lateCancellationsByDriver, driversWithDriverCancellationsSince, lockRideOf, BookingError,
};
