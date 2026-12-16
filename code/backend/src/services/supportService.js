// Support requests and the SOS button, user side (UC-08, UC-25, FR22, FR23, FR26, F32). The Support admin's work on tickets is phase B23.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const ticketRepo = require('../db/ticketRepo');
const userRepo = require('../db/userRepo');
const EVENTS = require('../sockets/events');
const { SOS_DEDUP_SEC } = require('../config/rules');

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

// ---------------------------------------------------------------------------------------------------------------------
// SOS (UC-25, FR26, F32)
// ---------------------------------------------------------------------------------------------------------------------

// Allowed for a passenger whose booking is accepted or on board (given as bookingId), or the driver of a ride in progress (given as rideId).
// The phone call to 911 is made by the app. A second press for the same booking or ride within 120 seconds returns the first ticket.
// Returns { ticketId, created, notifications }.
async function triggerSos(deps, userId, { bookingId = null, rideId = null, lng, lat, occurredAt }, now) {
  const refuse = () => new AppError('SOS_NOT_AVAILABLE', 'SOS is available during an accepted or ongoing trip.');
  const out = await withTransaction(deps.pool, async conn => {
    // The user row is locked before anything is read, so two presses at the same moment run one after the other and the second sees the first ticket.
    await conn.query('SELECT id FROM `user` WHERE id = ? FOR UPDATE', [userId]);

    let role, ride;
    if (bookingId !== null) {
      const b = await bookingOf(conn, userId, bookingId);
      if (!b || b.role !== 'passenger' || !['accepted', 'on_board'].includes(b.status)) throw refuse();
      role = 'passenger'; ride = b.ride_id;
    } else {
      const [rows] = await conn.query('SELECT driver_id, status FROM ride WHERE id = ?', [rideId]);
      if (!rows.length || rows[0].driver_id !== userId || rows[0].status !== 'in_progress') throw refuse();
      role = 'driver'; ride = rideId;
    }

    const since = new Date(now.getTime() - SOS_DEDUP_SEC * 1000);
    const existing = await ticketRepo.recentSos(conn, { userId, bookingId, rideId: bookingId === null ? ride : null, since });
    if (existing) return { ticketId: existing.id, created: false };

    const user = await userRepo.findById(conn, userId);
    const at = (occurredAt || now).toISOString();
    const location = lng !== undefined ? [lng, lat] : null; // UC-25 4a: without a location the ticket still opens
    const ticketId = await ticketRepo.create(conn, {
      userId, rideId: ride, bookingId, category: 'sos', priority: 'high', location, now,
      description: `SOS pressed by ${role} ${user.full_name} at ${at}. Booking ${bookingId ?? '-'} / ride ${ride}.` });
    return { ticketId, created: true, ride, location };
  });

  const notifications = out.created
    ? [{ to: 'admins', roles: ['support'], event: EVENTS.ADMIN_SOS, payload: { ticketId: out.ticketId, userId, rideId: out.ride, bookingId, location: out.location ? { lng: out.location[0], lat: out.location[1] } : null } }]
    : [];
  return { ticketId: out.ticketId, created: out.created, notifications };
}

module.exports = { createTicket, listMine, getTicket, triggerSos };
