// Support requests, user side (UC-08, FR22, FR23; the SOS button was removed, F57). The Support admin's work on tickets is phase B23.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const ticketRepo = require('../db/ticketRepo');
const EVENTS = require('../sockets/events');

const notFound = () => new AppError('NOT_FOUND', 'Not found.');

const toListItem = t => ({ id: t.id, category: t.category, priority: t.priority, status: t.status, createdAt: iso(t.created_at), resolution: t.resolution ?? null });

// ---------------------------------------------------------------------------------------------------------------------
// Support requests (UC-08)
// ---------------------------------------------------------------------------------------------------------------------

// The booking and its ride, with the user's part in them: 'passenger', 'driver', or null for a stranger.
async function bookingOf(conn, userId, bookingId) {
  const [rows] = await conn.query('SELECT b.id, b.ride_id, b.status, b.passenger_id, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id = ?', [bookingId]);
  if (!rows.length) return null;
  const b = rows[0];
  return { ...b, role: b.passenger_id === userId ? 'passenger' : b.driver_id === userId ? 'driver' : null };
}

// A ride the user drove, or a ride they have (had) a booking on.
async function mayUseRide(conn, userId, rideId) {
  const [rows] = await conn.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
  if (!rows.length) return false;
  if (rows[0].driver_id === userId) return true;
  const [mine] = await conn.query('SELECT 1 FROM booking WHERE ride_id = ? AND passenger_id = ? LIMIT 1', [rideId, userId]);
  return mine.length > 0;
}

// body: { category, description, bookingId?, rideId? }; evidence: { buffer, ext } or undefined. Returns { ticket, notifications }.
async function createTicket(deps, userId, body, evidence, now) {
  const { category, description } = body;
  let { bookingId = null, rideId = null } = body;
  if (['no_show_dispute', 'cash_dispute'].includes(category) && bookingId === null) {
    throw new AppError('BOOKING_REQUIRED', 'Choose the booking this request is about.');
  }

  if (bookingId !== null) {
    const b = await bookingOf(deps.pool, userId, bookingId);
    if (!b || !b.role) throw notFound(); // the booking is not the user's: the same answer as a missing one
    if (rideId !== null && rideId !== b.ride_id) throw new AppError('VALIDATION_FAILED', 'Some fields are missing or invalid.', [{ path: 'rideId', message: 'This ride does not belong to the booking' }]);
    rideId = b.ride_id;
    if (category === 'no_show_dispute') {
      if (b.role !== 'passenger') throw notFound(); // only the passenger who was marked as a no-show disputes it
      if (!(await ticketRepo.noShowDisputeAllowed(deps.pool, bookingId, now))) {
        throw new AppError('NO_SHOW_DISPUTE_WINDOW_CLOSED', 'A no-show can be disputed only within 48 hours of being marked.', { bookingStatus: b.status });
      }
    }
  } else if (rideId !== null && !(await mayUseRide(deps.pool, userId, rideId))) {
    throw notFound();
  }

  const evidencePath = evidence ? await deps.files.save({ kind: 'evidence', userId, buffer: evidence.buffer, ext: evidence.ext }) : null;
  let id;
  try {
    id = await withTransaction(deps.pool, conn => ticketRepo.create(conn, { userId, rideId, bookingId, category, description, evidencePath, now }));
  } catch (err) {
    if (evidencePath) await deps.files.remove(evidencePath);
    throw err;
  }
  const ticket = await ticketRepo.findById(deps.pool, id);
  return {
    ticket: { id, category: ticket.category, priority: ticket.priority, status: ticket.status, createdAt: iso(ticket.created_at) },
    notifications: [
      { to: 'user', userId, type: 'TICKET_RECEIVED', params: { ticketId: id } },
      { to: 'admins', roles: ['support'], event: EVENTS.ADMIN_TICKET, payload: { ticketId: id, category, priority: ticket.priority } },
    ],
  };
}

async function listMine(deps, userId, { limit, offset }) {
  return (await ticketRepo.listForUser(deps.pool, userId, { limit, offset })).map(toListItem);
}

// The user's own ticket. 404 for somebody else's.
async function getTicket(deps, userId, ticketId) {
  const t = await ticketRepo.findById(deps.pool, ticketId);
  if (!t || t.user_id !== userId) throw notFound();
  return { ...toListItem(t), description: t.description, rideId: t.ride_id, bookingId: t.booking_id, mergedIntoId: t.merged_into_id, hasEvidence: Boolean(t.evidence_path) };
}

module.exports = { createTicket, listMine, getTicket };
