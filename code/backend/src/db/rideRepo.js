// Rides: creation, editing and the checks around them (FR07, FR08, FR14, FR24, UC-12, UC-13, UC-22).
// Geometry is read and written in [lng, lat] order (see db/geo.js). Every function takes the connection first.
const { GEO_IN, pointOut, routeOut, pointWkt, lineWkt, parseLineWkt } = require('./geo');
const { mapErrors } = require('./errors');
const { START_EARLY_MIN, START_LATE_MIN, AUTO_END_EXTRA_MIN, END_PROMPT_EXTRA_MIN } = require('../config/rules');

const LIVE_RIDE_STATUSES = ['available', 'full', 'in_progress'];
const RIDE_CANCELLERS = ['driver', 'support', 'system'];

class RideError extends Error {
  constructor(code, message, details = {}) { super(message || code); this.name = 'RideError'; this.code = code; this.details = details; }
}

// The calendar date, in Jordan, of a moment in time. Times are stored in UTC, but re-verification dates are dates in Jordan (D6), and Jordan is
// UTC+3 all year, so a ride at 21:00 UTC on 31 December is already 1 January there.
const AMMAN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman', year: 'numeric', month: '2-digit', day: '2-digit' });
const localDate = date => AMMAN_DATE.format(date);

// A place as { address, coord: [lng, lat] }.
function place(p, what) {
  if (!p || typeof p.address !== 'string' || p.address === '') throw new TypeError(`${what} needs an address`);
  return { address: p.address, wkt: pointWkt(p.coord) };
}

// Stops are stored as JSON: [{ seq, address, lng, lat }], numbered 1..n in the order given. No stops is stored as NULL.
// The service checks that the route passes through them.
function stopsJson(stops) {
  if (!stops || stops.length === 0) return null;
  return JSON.stringify(stops.map((s, i) => {
    const [lng, lat] = s.coord || [s.lng, s.lat];
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || typeof s.address !== 'string') throw new TypeError('A stop needs an address and a coordinate');
    return { seq: i + 1, address: s.address, lng, lat };
  }));
}

// The time a ride keeps its driver and passengers busy: departure to departure + estimated duration + 30 minutes.
function windowFor(departureAt, estDurationMin) {
  return { from: departureAt, to: new Date(departureAt.getTime() + (estDurationMin + 30) * 60 * 1000) };
}

// Creates a ride in one statement that copies, from the driver's profile and the settings at this moment, the vehicle type and the
// rate per km (rate_per_km_<vehicle_type>). seats_available = seats. Returns the new id, or null when the driver is not approved or
// has a vehicle change waiting (UC-15 1b: ride creation is blocked while pending_vehicle is set).
// FR01: a ride may not depart after the driver's re-verification date (the date itself is fine; the date is the Jordan calendar date of the
// departure). Otherwise it throws RideError RIDE_AFTER_REVERIFICATION.
async function create(conn, { driverId, start, end, routeCoords, stops, departureAt, estDurationMin, seats }) {
  const s = place(start, 'start'), e = place(end, 'end');
  if (!(departureAt instanceof Date)) throw new TypeError('departureAt must be a Date');
  const departureDate = localDate(departureAt);
  const [r] = await mapErrors(() => conn.query(
    `INSERT INTO ride (driver_id, start_address, start_point, end_address, end_point, route, stops, departure_at, est_duration_min, rate_per_km, vehicle_type, seats_total, seats_available)
     SELECT dp.user_id, ?, ${GEO_IN}, ?, ${GEO_IN}, ${GEO_IN}, ?, ?, ?, CAST(st.setting_value AS DECIMAL(6,3)), dp.vehicle_type, ?, ?
     FROM driver_profile dp
     JOIN setting st ON st.setting_key = CONCAT('rate_per_km_', dp.vehicle_type)
     WHERE dp.user_id = ? AND dp.driver_status = 'approved' AND dp.pending_vehicle IS NULL
       AND (dp.reverification_date IS NULL OR ? <= dp.reverification_date)`,
    [s.address, s.wkt, e.address, e.wkt, lineWkt(routeCoords), stopsJson(stops), departureAt, estDurationMin, seats, seats, driverId, departureDate]));
  if (r.affectedRows === 1) return r.insertId;
  // refused: say so clearly when the only thing wrong is the date (a driver who is not approved, or has a vehicle change waiting, still gets null)
  const [late] = await conn.query(
    "SELECT DATE_FORMAT(reverification_date, '%Y-%m-%d') AS d FROM driver_profile WHERE user_id = ? AND driver_status = 'approved' AND pending_vehicle IS NULL AND reverification_date < ?", [driverId, departureDate]);
  if (late.length) throw reverificationError(late[0].d, departureDate);
  return null;
}

function reverificationError(reverificationDate, departureDate) {
  return new RideError('RIDE_AFTER_REVERIFICATION',
    `The ride departs on ${departureDate}, after the driver's re-verification date ${reverificationDate}`, { reverificationDate, departureDate });
}

// Rides that still occupy the driver: available, full or in progress (the limit is MAX_ACTIVE_RIDES).
async function countActiveByDriver(conn, driverId) {
  const [rows] = await conn.query("SELECT COUNT(*) AS n FROM ride WHERE driver_id = ? AND status IN ('available','full','in_progress')", [driverId]);
  return Number(rows[0].n);
}

// One ride with its points and route out as coordinates, or null.
async function findById(conn, id) {
  const [rows] = await conn.query(
    `SELECT r.*, ${pointOut('r.start_point', 'start')}, ${pointOut('r.end_point', 'end')}, ${routeOut('r.route', 'route_wkt')} FROM ride r WHERE r.id = ?`, [id]);
  if (!rows.length) return null;
  const { start_point, end_point, route, route_wkt, start_lng, start_lat, end_lng, end_lat, ...ride } = rows[0];
  return { ...ride, start: [start_lng, start_lat], end: [end_lng, end_lat], routeCoords: parseLineWkt(route_wkt) };
}

// The driver's rides, newest departure first (no geometry). `statuses` narrows the list.
// `order` is 'desc' (default, newest departure first) or 'asc' (soonest first).
async function listByDriver(conn, driverId, { statuses, limit = 50, offset = 0, order = 'desc' } = {}) {
  const dir = order === 'asc' ? 'ASC' : 'DESC';
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const where = ['driver_id = ?'], params = [driverId];
  if (statuses && statuses.length) { where.push(`status IN (${statuses.map(() => '?').join(', ')})`); params.push(...statuses); }
  const [rows] = await conn.query(
    `SELECT id, driver_id, start_address, end_address, stops, departure_at, est_duration_min, rate_per_km, vehicle_type, seats_total, seats_available, actual_km, status,
            started_at, ended_at, ended_by, cancelled_by, cancel_reason, cancelled_at,
            (SELECT COUNT(*) FROM booking b WHERE b.ride_id = ride.id AND b.status = 'completed') AS completed_bookings,
            (SELECT COALESCE(SUM(b.fare), 0) FROM booking b WHERE b.ride_id = ride.id AND b.status = 'completed') AS fare_total
     FROM ride WHERE ${where.join(' AND ')} ORDER BY departure_at ${dir}, id ${dir} LIMIT ? OFFSET ?`, [...params, lim, off]);
  return rows;
}

// Edit a ride nobody has been accepted on yet (pending requests do not block it). May rewrite the route and the stops.
// Fields: start, end ({address, coord}), routeCoords, stops (array, [] clears them), departureAt, estDurationMin.
// FR01: when departureAt changes it may not be moved past the driver's re-verification date (RideError RIDE_AFTER_REVERIFICATION); other edits
// are not affected. Returns affectedRows: 0 when the ride is not available/full, or a booking is accepted or on board.
async function updateBeforeAcceptance(conn, rideId, fields = {}) {
  const sets = [], params = [];
  if (fields.start) { const s = place(fields.start, 'start'); sets.push(`start_address = ?, start_point = ${GEO_IN}`); params.push(s.address, s.wkt); }
  if (fields.end) { const e = place(fields.end, 'end'); sets.push(`end_address = ?, end_point = ${GEO_IN}`); params.push(e.address, e.wkt); }
  if (fields.routeCoords) { sets.push(`route = ${GEO_IN}`); params.push(lineWkt(fields.routeCoords)); }
  if (fields.stops !== undefined) { sets.push('stops = ?'); params.push(stopsJson(fields.stops)); }
  const where = [];
  let departureDate = null;
  if (fields.departureAt !== undefined) {
    if (!(fields.departureAt instanceof Date)) throw new TypeError('departureAt must be a Date');
    departureDate = localDate(fields.departureAt);
    sets.push('departure_at = ?'); params.push(fields.departureAt);
    where.push('AND NOT EXISTS (SELECT 1 FROM driver_profile dp WHERE dp.user_id = ride.driver_id AND dp.reverification_date < ?)'); // FR01
  }
  if (fields.estDurationMin !== undefined) { sets.push('est_duration_min = ?'); params.push(fields.estDurationMin); }
  if (!sets.length) return 0;
  const [r] = await mapErrors(() => conn.query(
    `UPDATE ride SET ${sets.join(', ')}
     WHERE id = ? AND status IN ('available','full')
       AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = ride.id AND b.status IN ('accepted','on_board'))
       ${where.join(' ')}`,
    [...params, rideId, ...(departureDate ? [departureDate] : [])]));
  if (r.affectedRows === 0 && departureDate) {
    // refused: was it the date? (only if the ride could otherwise be edited)
    const [late] = await conn.query(
      `SELECT DATE_FORMAT(dp.reverification_date, '%Y-%m-%d') AS d FROM ride r JOIN driver_profile dp ON dp.user_id = r.driver_id
       WHERE r.id = ? AND r.status IN ('available','full') AND dp.reverification_date < ?
         AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = r.id AND b.status IN ('accepted','on_board'))`, [rideId, departureDate]);
    if (late.length) throw reverificationError(late[0].d, departureDate);
  }
  return r.affectedRows;
}

// Offer more seats: adds the difference to seats_available and makes a full ride available again.
// Returns affectedRows (0 unless newTotal is higher and the ride is available or full). The service checks newTotal <= seat_capacity - 1.
async function increaseSeats(conn, rideId, newTotal) {
  if (!Number.isInteger(newTotal) || newTotal < 1) throw new RangeError('newTotal must be a whole number of seats');
  const [r] = await conn.query(
    `UPDATE ride SET seats_available = seats_available + (? - seats_total), seats_total = ?, status = 'available'
     WHERE id = ? AND ? > seats_total AND status IN ('available','full')`, [newTotal, newTotal, rideId, newTotal]);
  return r.affectedRows;
}

// True if [from, to) overlaps something the user is already doing: a live booking of theirs (accepted, on_board) or a ride they
// drive (available, full, in_progress). Each existing item occupies departure_at to departure_at + est_duration_min + 30 minutes;
// touching ends do not overlap. Use windowFor() to build from/to. excludeBookingId / excludeRideId skip the item being edited.
async function userHasOverlap(conn, userId, from, to, { excludeBookingId = null, excludeRideId = null } = {}) {
  const busy = 'r.departure_at < ? AND DATE_ADD(r.departure_at, INTERVAL r.est_duration_min + 30 MINUTE) > ?';
  const [rows] = await conn.query(
    `SELECT 1 AS hit FROM booking b JOIN ride r ON r.id = b.ride_id
       WHERE b.passenger_id = ? AND b.status IN ('accepted','on_board') AND (? IS NULL OR b.id <> ?) AND ${busy}
     UNION ALL
     SELECT 1 FROM ride r
       WHERE r.driver_id = ? AND r.status IN ('available','full','in_progress') AND (? IS NULL OR r.id <> ?) AND ${busy}
     LIMIT 1`,
    [userId, excludeBookingId, excludeBookingId, to, from, userId, excludeRideId, excludeRideId, to, from]);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ride lifecycle (FR15, FR16, FR18, FR20, UC-14, UC-24). Each function is one conditional UPDATE whose WHERE names the allowed
// "from" states; affectedRows 0 means the transition is not allowed. Money and bookings are handled by the callers.
// ---------------------------------------------------------------------------------------------------------------------

// Start: only an available or full ride with at least one accepted booking, from 15 minutes before to 30 minutes after departure.
async function start(conn, rideId, now) {
  const [r] = await conn.query(
    `UPDATE ride SET status = 'in_progress', started_at = ?
     WHERE id = ? AND status IN ('available','full')
       AND ? BETWEEN DATE_SUB(departure_at, INTERVAL ${START_EARLY_MIN} MINUTE) AND DATE_ADD(departure_at, INTERVAL ${START_LATE_MIN} MINUTE)
       AND EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = ride.id AND b.status = 'accepted')`,
    [now, rideId, now]);
  return r.affectedRows;
}

// Support force-cancels a ride that is IN PROGRESS (F5): cancelled by support, no fare, no commission. cancel() only handles unstarted rides.
// The caller holds the ride lock. Returns affectedRows.
async function cancelInProgress(conn, rideId, reason, now) {
  const [r] = await mapErrors(() => conn.query(
    "UPDATE ride SET status = 'cancelled', cancelled_by = 'support', cancel_reason = ?, cancelled_at = ? WHERE id = ? AND status = 'in_progress'", [reason ?? null, now, rideId]));
  return r.affectedRows;
}

// Live distance from the GPS running total. Only while in progress, and it never goes backwards.
async function updateActualKm(conn, rideId, km) {
  const [r] = await conn.query("UPDATE ride SET actual_km = ? WHERE id = ? AND status = 'in_progress' AND (actual_km IS NULL OR actual_km <= ?)", [km, rideId, km]);
  return r.affectedRows;
}

// End a ride in progress ('driver' or 'system'). actualKm may be null only if actual_km is already set (the CHECK refuses a completed
// ride without a distance).
async function end(conn, rideId, endedBy, actualKm, now) {
  if (endedBy !== 'driver' && endedBy !== 'system') throw new RangeError("endedBy must be 'driver' or 'system'");
  const [r] = await mapErrors(() => conn.query(
    "UPDATE ride SET status = 'completed', ended_at = ?, ended_by = ?, actual_km = COALESCE(?, actual_km) WHERE id = ? AND status = 'in_progress'",
    [now, endedBy, actualKm, rideId]));
  return r.affectedRows;
}

// Cancel a ride that has not started ('driver', 'support' or 'system'). The caller cancels the bookings and pays any compensation.
async function cancel(conn, rideId, by, reason, now) {
  if (!RIDE_CANCELLERS.includes(by)) throw new RangeError(`by must be one of ${RIDE_CANCELLERS.join(', ')}`);
  const [r] = await mapErrors(() => conn.query(
    "UPDATE ride SET status = 'cancelled', cancelled_by = ?, cancel_reason = ?, cancelled_at = ? WHERE id = ? AND status IN ('available','full')",
    [by, reason ?? null, now, rideId]));
  return r.affectedRows;
}

// Rides that can no longer be started (more than START_LATE_MIN past departure) and never were: available or full -> expired.
// Returns their ids. Their pending requests expire through bookingRepo.expirePending.
async function expireUnstarted(conn, now) {
  const [rows] = await conn.query(
    `SELECT id FROM ride WHERE status IN ('available','full') AND DATE_ADD(departure_at, INTERVAL ${START_LATE_MIN} MINUTE) < ? ORDER BY id FOR UPDATE`, [now]);
  const ids = rows.map(r => r.id);
  if (ids.length) await conn.query("UPDATE ride SET status = 'expired' WHERE id IN (?) AND status IN ('available','full')", [ids]);
  return ids;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lists and single steps for the scheduled jobs (src/jobs). All times are passed in; nothing here reads the clock.
// ---------------------------------------------------------------------------------------------------------------------

// Ids of available or full rides that can no longer be started (more than START_LATE_MIN past departure), oldest first.
async function listUnstartedDue(conn, now) {
  const [rows] = await conn.query(
    `SELECT id FROM ride WHERE status IN ('available','full') AND DATE_ADD(departure_at, INTERVAL ${START_LATE_MIN} MINUTE) < ? ORDER BY departure_at, id`, [now]);
  return rows.map(r => r.id);
}

// Expires ONE ride that is still due (re-checked, so it is safe after a race). Returns affectedRows.
async function expireOne(conn, rideId, now) {
  const [r] = await conn.query(
    `UPDATE ride SET status = 'expired' WHERE id = ? AND status IN ('available','full') AND DATE_ADD(departure_at, INTERVAL ${START_LATE_MIN} MINUTE) < ?`, [rideId, now]);
  return r.affectedRows;
}

// Ids of rides in progress that nobody ended: more than est_duration_min + 120 minutes past departure.
async function listAutoEndDue(conn, now) {
  const [rows] = await conn.query(
    `SELECT id FROM ride WHERE status = 'in_progress' AND DATE_ADD(departure_at, INTERVAL est_duration_min + ${AUTO_END_EXTRA_MIN} MINUTE) < ? ORDER BY departure_at, id`, [now]);
  return rows.map(r => r.id);
}

// Available or full rides leaving in [from, to), with the driver and the accepted passengers (for reminders).
async function listDepartingBetween(conn, from, to) {
  const [rows] = await conn.query(
    `SELECT r.id, r.driver_id, r.departure_at, r.status,
            (SELECT GROUP_CONCAT(b.passenger_id ORDER BY b.id) FROM booking b WHERE b.ride_id = r.id AND b.status = 'accepted') AS passengers
     FROM ride r WHERE r.status IN ('available','full') AND r.departure_at >= ? AND r.departure_at < ? ORDER BY r.departure_at, r.id`, [from, to]);
  return rows.map(r => ({ id: r.id, driverId: r.driver_id, departureAt: r.departure_at, status: r.status, passengerIds: r.passengers ? r.passengers.split(',').map(Number) : [] }));
}

// Rides in progress whose "end the ride" prompt time (departure + est_duration_min + END_PROMPT_EXTRA_MIN) falls in [from, to).
async function listEndPromptBetween(conn, from, to) {
  const [rows] = await conn.query(
    `SELECT id, driver_id, departure_at FROM ride WHERE status = 'in_progress'
       AND DATE_ADD(departure_at, INTERVAL est_duration_min + ${END_PROMPT_EXTRA_MIN} MINUTE) >= ?
       AND DATE_ADD(departure_at, INTERVAL est_duration_min + ${END_PROMPT_EXTRA_MIN} MINUTE) < ? ORDER BY departure_at, id`, [from, to]);
  return rows.map(r => ({ id: r.id, driverId: r.driver_id, departureAt: r.departure_at }));
}

// Ids of the driver's active rides: available, full or in progress (account deletion needs none).
async function activeIdsForDriver(conn, driverId) {
  const [rows] = await conn.query("SELECT id FROM ride WHERE driver_id = ? AND status IN ('available','full','in_progress') ORDER BY id", [driverId]);
  return rows.map(r => r.id);
}

// Changes the number of seats of a ride nobody has been accepted on (UC-22): all seats are free, so seats_available = seats, and a full ride
// becomes available. Returns affectedRows (0 when the ride is not available or full, or a booking is accepted or on board).
async function updateSeatsBeforeAcceptance(conn, rideId, seats) {
  if (!Number.isInteger(seats) || seats < 1) throw new RangeError('seats must be a whole number, 1 or more');
  const [r] = await conn.query(
    `UPDATE ride SET seats_total = ?, seats_available = ?, status = 'available'
     WHERE id = ? AND status IN ('available','full')
       AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = ride.id AND b.status IN ('accepted','on_board'))`, [seats, seats, rideId]);
  return r.affectedRows;
}

// How many bookings of a ride are pending, accepted and on board.
async function countBookings(conn, rideId) {
  const [rows] = await conn.query("SELECT status, COUNT(*) AS n FROM booking WHERE ride_id = ? AND status IN ('pending','accepted','on_board') GROUP BY status", [rideId]);
  const by = Object.fromEntries(rows.map(r => [r.status, Number(r.n)]));
  return { pending: by.pending || 0, accepted: by.accepted || 0, onBoard: by.on_board || 0 };
}

module.exports = {
  cancelInProgress, updateSeatsBeforeAcceptance, countBookings, activeIdsForDriver, create, countActiveByDriver, findById, listByDriver, updateBeforeAcceptance, increaseSeats, userHasOverlap, windowFor,
  RideError, localDate, start, updateActualKm, end, cancel, expireUnstarted, listUnstartedDue, expireOne, listAutoEndDue, listDepartingBetween, listEndPromptBetween, LIVE_RIDE_STATUSES,
};
