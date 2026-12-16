// Support tickets (FR23, FR26, UC-25). The ticket id is the reference number the user sees.
const { GEO_IN, pointWkt } = require('./geo');
const { mapErrors } = require('./errors');
const { NO_SHOW_DISPUTE_HOURS, NO_SHOW_WAIT_MIN } = require('../config/rules');

const CATEGORIES = ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem', 'sos', 'system_review'];
const WORKING_STATES = ['open', 'on_hold', 'escalated'];

// Creates a ticket. An SOS is always high priority (and is the only category that may carry a location, [lng, lat]).
async function create(conn, { userId, rideId = null, bookingId = null, category, priority = 'normal', description, evidencePath = null, location = null, now = null }) {
  if (!CATEGORIES.includes(category)) throw new RangeError(`category must be one of ${CATEGORIES.join(', ')}`);
  if (typeof description !== 'string' || description.trim() === '') throw new RangeError('A ticket needs a description');
  const prio = category === 'sos' ? 'high' : priority;
  const cols = ['user_id', 'ride_id', 'booking_id', 'category', 'priority', 'description', 'evidence_path', 'location'];
  const marks = ['?', '?', '?', '?', '?', '?', '?', location ? GEO_IN : '?'];
  const vals = [userId, rideId, bookingId, category, prio, description, evidencePath, location ? pointWkt(location) : null];
  if (now) { cols.push('created_at'); marks.push('?'); vals.push(now); }
  const [r] = await mapErrors(() => conn.query(`INSERT INTO support_ticket (${cols.join(', ')}) VALUES (${marks.join(', ')})`, vals));
  return r.insertId;
}

async function findById(conn, id) {
  const [rows] = await conn.query("SELECT t.*, ST_AsText(t.location, 'axis-order=long-lat') AS location_wkt FROM support_ticket t WHERE t.id = ?", [id]);
  return rows[0] || null;
}

// The Support queue: SOS and other high-priority tickets first, then oldest first. `status` narrows it to one state;
// by default every ticket that is not resolved or merged. `category` and `priority` narrow it further.
async function queue(conn, { status, category, priority, limit = 100, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT t.id, t.user_id, u.full_name, u.phone, t.ride_id, t.booking_id, t.category, t.priority, t.status, t.description, t.created_at
     FROM support_ticket t JOIN \`user\` u ON u.id = t.user_id
     WHERE ${status ? 't.status = ?' : "t.status IN ('open','on_hold','escalated')"}${category ? ' AND t.category = ?' : ''}${priority ? ' AND t.priority = ?' : ''}
     ORDER BY t.priority = 'high' DESC, t.created_at, t.id LIMIT ? OFFSET ?`, [...(status ? [status] : []), ...(category ? [category] : []), ...(priority ? [priority] : []), lim, off]);
  return rows;
}

// The user's own tickets, newest first (UC-08).
async function listForUser(conn, userId, { limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 101);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT id, category, priority, status, created_at, resolution FROM support_ticket WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`, [userId, lim, off]);
  return rows;
}

// The SOS of this user for the same booking (a passenger) or the same ride (a driver) created at or after `since`, or null (F32: a second press
// within 120 seconds is the same emergency). A passenger's SOS has the booking; a driver's has only the ride.
async function recentSos(conn, { userId, bookingId = null, rideId = null, since }) {
  const [rows] = await conn.query(
    `SELECT id, ride_id, booking_id, priority, status, created_at, ST_Longitude(location) AS lng, ST_Latitude(location) AS lat FROM support_ticket
     WHERE user_id = ? AND category = 'sos' AND created_at >= ? AND ((? IS NOT NULL AND booking_id = ?) OR (? IS NOT NULL AND booking_id IS NULL AND ride_id = ?))
     ORDER BY id DESC LIMIT 1`, [userId, since, bookingId, bookingId, rideId, rideId]);
  return rows[0] || null;
}

// Moves a ticket between open, on_hold and escalated. (resolved and merged have their own functions.) Returns affectedRows.
async function setStatus(conn, id, status) {
  if (!WORKING_STATES.includes(status)) throw new RangeError(`status must be one of ${WORKING_STATES.join(', ')}; use resolve() or merge() for the others`);
  const [r] = await conn.query("UPDATE support_ticket SET status = ? WHERE id = ? AND status IN ('open','on_hold','escalated')", [status, id]);
  return r.affectedRows;
}

// Merges a duplicate into another ticket that is not itself merged. Merging a ticket into itself is refused by a trigger (IMMUTABLE).
// Returns affectedRows (0 = already resolved or merged, or the target is missing or merged).
async function merge(conn, id, intoId) {
  const [r] = await mapErrors(() => conn.query(
    `UPDATE support_ticket SET status = 'merged', merged_into_id = ?
     WHERE id = ? AND status IN ('open','on_hold','escalated')
       AND EXISTS (SELECT 1 FROM (SELECT id FROM support_ticket WHERE id = ? AND status <> 'merged') AS target)`,
    [intoId, id, intoId]));
  return r.affectedRows;
}

// Resolves a ticket with the admin and a written resolution. Returns affectedRows (0 = already resolved or merged).
async function resolve(conn, id, adminId, resolution) {
  if (typeof resolution !== 'string' || resolution.trim() === '') throw new RangeError('A resolution is required');
  const [r] = await mapErrors(() => conn.query(
    "UPDATE support_ticket SET status = 'resolved', resolved_by = ?, resolution = ? WHERE id = ? AND status IN ('open','on_hold','escalated')", [adminId, resolution, id]));
  return r.affectedRows;
}

// A no-show can be disputed within 48 hours of the no-show (FR20). The schema has no "no-show time" column, so it is taken from the
// deposit-forfeit ledger row written when the no-show was marked; without one, arrival + the 10-minute wait.
async function noShowDisputeAllowed(conn, bookingId, now) {
  const [rows] = await conn.query(
    `SELECT COALESCE((SELECT MIN(t.created_at) FROM wallet_transaction t WHERE t.booking_id = b.id AND t.type = 'deposit_forfeit'),
                     DATE_ADD(b.arrived_at, INTERVAL ${NO_SHOW_WAIT_MIN} MINUTE)) AS no_show_at
     FROM booking b WHERE b.id = ? AND b.status = 'no_show'`, [bookingId]);
  if (!rows.length || rows[0].no_show_at === null) return false;
  return now.getTime() <= new Date(rows[0].no_show_at).getTime() + NO_SHOW_DISPUTE_HOURS * 3600 * 1000;
}

// Support note on a ride (O5): appends a line to the ride's open system_review ticket, or creates that ticket (opened for the
// driver) if there is none. Used for GPS_FALLBACK and ROUTE_LENGTH_USED notes. Returns the ticket id.
async function addSystemReviewNote(conn, { rideId, driverId, line, now = null }) {
  const [rows] = await conn.query(
    "SELECT id FROM support_ticket WHERE ride_id = ? AND category = 'system_review' AND status IN ('open','on_hold','escalated') ORDER BY id LIMIT 1 FOR UPDATE", [rideId]);
  if (rows.length) {
    await conn.query("UPDATE support_ticket SET description = CONCAT(description, '\n', ?) WHERE id = ?", [line, rows[0].id]);
    return rows[0].id;
  }
  return create(conn, { userId: driverId, rideId, category: 'system_review', priority: 'normal', description: line, now });
}

module.exports = { listForUser, recentSos, create, findById, queue, setStatus, merge, resolve, noShowDisputeAllowed, addSystemReviewNote, CATEGORIES };
