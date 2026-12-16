// The Support admin's work (UC-20, FR17, FR18, FR22, FR23, D11, F10): the queue, a ticket with all its evidence, status changes, merging, resolving, the
// decision on a disputed cash payment, and the reversals of a no-show forfeit, a late-cancellation compensation and a fare. Every change runs in ONE
// transaction with its audit row and the people concerned are told only after it commits. Money moves only through walletRepo and services/payments.js.
// LOCK ORDER for anything that touches a booking: ride -> booking -> user (db/bookingRepo.js).
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { fromCents, toCents } = require('../db/money');
const { withTransaction, retryOnDeadlock } = require('../db/tx');
const ticketRepo = require('../db/ticketRepo');
const bookingRepo = require('../db/bookingRepo');
const rideRepo = require('../db/rideRepo');
const walletRepo = require('../db/walletRepo');
const paymentRepo = require('../db/paymentRepo');
const messageRepo = require('../db/messageRepo');
const ratingRepo = require('../db/ratingRepo');
const userRepo = require('../db/userRepo');
const auditRepo = require('../db/auditRepo');
const EVENTS = require('../sockets/events');
const payments = require('./payments');
const { paidNotifications } = require('./paymentService');
const { toBooking } = require('../serializers/booking');
const { toDriverRide } = require('../serializers/ride');
const { CASH_NOSHOW_DECISION_DAYS } = require('../config/rules');

const DAY = 24 * 3600 * 1000;
const DECISION_CATEGORIES = ['cash_dispute', 'no_show_dispute'];
const notFound = what => new AppError('NOT_FOUND', `${what} not found.`);
const audit = (conn, adminId, action, targetType, targetId, reason, now) => auditRepo.record(conn, { adminId, action, targetType, targetId, reason: reason == null ? null : String(reason).slice(0, 500), now });

// ---------------------------------------------------------------------------------------------------------------------
// The queue and one ticket
// ---------------------------------------------------------------------------------------------------------------------

// SOS and high-priority tickets first, then oldest first. A cash or no-show dispute has to be decided within 3 days (UC-20 4c).
async function queue(deps, { status, category, priority, limit, offset }) {
  const rows = await ticketRepo.queue(deps.pool, { status, category, priority, limit, offset });
  return rows.map(t => ({
    id: t.id, category: t.category, priority: t.priority, status: t.status, createdAt: iso(t.created_at),
    decideBy: DECISION_CATEGORIES.includes(t.category) ? iso(new Date(new Date(t.created_at).getTime() + CASH_NOSHOW_DECISION_DAYS * DAY)) : null,
    user: { id: t.user_id, fullName: t.full_name, phone: t.phone }, rideId: t.ride_id, bookingId: t.booking_id, description: t.description,
  }));
}

const toTicket = t => ({
  id: t.id, category: t.category, priority: t.priority, status: t.status, description: t.description, resolution: t.resolution ?? null,
  mergedIntoId: t.merged_into_id, resolvedBy: t.resolved_by, rideId: t.ride_id, bookingId: t.booking_id, createdAt: iso(t.created_at),
});

const POINT = /^POINT\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/;
const parsePoint = wkt => { const m = wkt && POINT.exec(wkt); return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null; };

// The booking with the evidence the decision needs: the arrival position against the pickup point (a no-show dispute is decided on it).
async function noShowEvidence(conn, bookingId) {
  const [rows] = await conn.query(
    `SELECT arrived_at, ST_AsText(arrived_point, 'axis-order=long-lat') AS arrived, ST_AsText(pickup_point, 'axis-order=long-lat') AS pickup,
            ST_Distance(arrived_point, pickup_point) AS metres FROM booking WHERE id = ? AND arrived_at IS NOT NULL`, [bookingId]);
  if (!rows.length) return null;
  const r = rows[0];
  return { arrivedAt: iso(r.arrived_at), arrivedPoint: parsePoint(r.arrived), pickupPoint: parsePoint(r.pickup), distanceM: r.metres === null ? null : Math.round(Number(r.metres)) };
}

async function getTicket(deps, ticketId) {
  const t = await ticketRepo.findById(deps.pool, ticketId);
  if (!t) throw notFound('Ticket');
  const [user, view, ride, payments_, chat, evidence] = await Promise.all([
    userRepo.findById(deps.pool, t.user_id),
    t.booking_id ? bookingRepo.findWithRide(deps.pool, t.booking_id) : null,
    t.ride_id ? rideRepo.findById(deps.pool, t.ride_id) : null,
    t.booking_id ? deps.pool.query('SELECT id, user_id, type, amount, status, reverses_id, note, created_at FROM wallet_transaction WHERE booking_id = ? ORDER BY id', [t.booking_id]).then(r => r[0]) : [],
    t.booking_id ? messageRepo.listForBooking(deps.pool, t.booking_id, { limit: 500 }) : [],
    t.booking_id ? noShowEvidence(deps.pool, t.booking_id) : null,
  ]);
  const passengerRatings = view ? await ratingRepo.passengerSummaries(deps.pool, [view.passenger_id]) : {};
  return {
    ticket: toTicket(t),
    user: { id: user.id, fullName: user.full_name, phone: user.phone, status: user.status },
    booking: view ? toBooking(view, { viewer: 'driver', passengerRating: passengerRatings[view.passenger_id] }) : null,
    ride: ride ? toDriverRide(ride, await rideRepo.countBookings(deps.pool, ride.id)) : null,
    evidenceUrl: t.evidence_path ? `/api/v1/admin/support/tickets/${t.id}/evidence` : null,
    location: parsePoint(t.location_wkt),
    payments: payments_.map(p => ({ id: p.id, userId: p.user_id, type: p.type, amount: fromCents(toCents(p.amount)), status: p.status, reversesId: p.reverses_id, note: p.note, createdAt: iso(p.created_at) })),
    chat: chat.map(m => ({ id: m.id, senderId: m.sender_id, body: m.body, sentAt: iso(m.sent_at) })), // empty once the monthly purge has deleted them
    noShowEvidence: evidence,
  };
}

async function openEvidence(deps, ticketId) {
  const t = await ticketRepo.findById(deps.pool, ticketId);
  if (!t) throw notFound('Ticket');
  if (!t.evidence_path) throw notFound('Evidence');
  return deps.files.open(t.evidence_path); // FILE_MISSING (404) when the file is gone
}

// ---------------------------------------------------------------------------------------------------------------------
// Status, merge, resolve
// ---------------------------------------------------------------------------------------------------------------------
async function setStatus(deps, adminId, ticketId, { status, reason }, now) {
  const userId = await withTransaction(deps.pool, async conn => {
    const t = await ticketRepo.findById(conn, ticketId);
    if (!t) throw notFound('Ticket');
    if ((await ticketRepo.setStatus(conn, ticketId, status)) !== 1) throw new AppError('TICKET_CLOSED', 'This ticket is already resolved or merged.', { status: t.status });
    await audit(conn, adminId, 'set_ticket_status', 'support_ticket', ticketId, `${status}: ${reason}`, now);
    return t.user_id;
  });
  return { result: toTicket(await ticketRepo.findById(deps.pool, ticketId)), notifications: [{ to: 'user', userId, type: 'TICKET_UPDATED', params: { ticketId } }] };
}

// A duplicate is merged into another ticket that is not itself merged (UC-20 4b). Merging a ticket into itself is refused by the database (IMMUTABLE).
async function merge(deps, adminId, ticketId, { intoTicketId, reason }, now) {
  const userId = await withTransaction(deps.pool, async conn => {
    const t = await ticketRepo.findById(conn, ticketId);
    if (!t) throw notFound('Ticket');
    if ((await ticketRepo.merge(conn, ticketId, intoTicketId)) !== 1) {
      if (['resolved', 'merged'].includes(t.status)) throw new AppError('TICKET_CLOSED', 'This ticket is already resolved or merged.', { status: t.status });
      throw new AppError('MERGE_NOT_ALLOWED', 'The ticket to merge into does not exist or is itself merged.', { intoTicketId });
    }
    await audit(conn, adminId, 'merge_ticket', 'support_ticket', ticketId, `into #${intoTicketId}: ${reason}`, now);
    return t.user_id;
  });
  return { result: toTicket(await ticketRepo.findById(deps.pool, ticketId)), notifications: [{ to: 'user', userId, type: 'TICKET_UPDATED', params: { ticketId } }] };
}

// Resolving a system_review ticket is how Support clears a late-cancellation flag (UC-16).
async function resolve(deps, adminId, ticketId, { resolution }, now) {
  const userId = await withTransaction(deps.pool, async conn => {
    const t = await ticketRepo.findById(conn, ticketId);
    if (!t) throw notFound('Ticket');
    if ((await ticketRepo.resolve(conn, ticketId, adminId, resolution)) !== 1) throw new AppError('TICKET_CLOSED', 'This ticket is already resolved or merged.', { status: t.status });
    await audit(conn, adminId, 'resolve_ticket', 'support_ticket', ticketId, resolution, now);
    return t.user_id;
  });
  return { result: toTicket(await ticketRepo.findById(deps.pool, ticketId)), notifications: [{ to: 'user', userId, type: 'TICKET_RESOLVED', params: { ticketId, resolution } }] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Money decisions on a booking
// ---------------------------------------------------------------------------------------------------------------------

// Locks the ride, then the booking. Returns the booking row, or throws 404.
async function lockBooking(conn, bookingId) {
  if ((await bookingRepo.lockRideOf(conn, bookingId)) === null) throw notFound('Booking');
  const [[b]] = await conn.query('SELECT b.id, b.status, b.payment_status, b.passenger_id, b.ride_id, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id = ? FOR UPDATE OF b', [bookingId]);
  return b;
}

const adminBookingView = async (conn, bookingId) => {
  const v = await bookingRepo.findWithRide(conn, bookingId);
  const ratings = await ratingRepo.passengerSummaries(conn, [v.passenger_id]);
  return toBooking(v, { viewer: 'driver', passengerRating: ratings[v.passenger_id] });
};

// A disputed cash payment (FR17, D11): Support decides. `paid` releases the deposit; `defaulted` gives the deposit to the driver and makes the rest a debt
// that the next top-up pays. The booking's open cash_dispute tickets are resolved with the same text.
async function decideCash(deps, adminId, bookingId, { outcome, reason }, now) {
  const text = `${outcome}: ${reason}`;
  const done = await retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const b = await lockBooking(conn, bookingId);
    if (b.payment_status !== 'disputed') throw new AppError('NOT_DISPUTED', 'This payment is not in dispute.', { paymentStatus: b.payment_status });
    let debtCents = 0;
    if (outcome === 'paid') {
      if ((await paymentRepo.markPaid(conn, bookingId)) !== 1) throw new AppError('NOT_DISPUTED', 'This payment is not in dispute.');
    } else {
      const r = await payments.defaultBooking(conn, { bookingId, now });
      if (!r) throw new AppError('NOT_DISPUTED', 'This payment is not in dispute.');
      debtCents = r.debtCents;
    }
    await audit(conn, adminId, 'decide_cash_dispute', 'booking', bookingId, text, now);
    const [open] = await conn.query("SELECT id, user_id FROM support_ticket WHERE booking_id = ? AND category = 'cash_dispute' AND status IN ('open','on_hold','escalated') ORDER BY id FOR UPDATE", [bookingId]);
    for (const t of open) await ticketRepo.resolve(conn, t.id, adminId, text);
    return { b, debtCents, tickets: open };
  }));

  const view = await bookingRepo.findWithRide(deps.pool, bookingId);
  const notifications = outcomeNotifications(outcome, view, done.debtCents);
  for (const t of done.tickets) notifications.push({ to: 'user', userId: t.user_id, type: 'TICKET_RESOLVED', params: { ticketId: t.id, resolution: text } });
  return { result: await adminBookingView(deps.pool, bookingId), notifications };
}

function outcomeNotifications(outcome, v, debtCents) {
  if (outcome === 'paid') return paidNotifications(v);
  const status = { to: 'room', room: `user:${v.passenger_id}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId: v.id, status: 'completed', paymentStatus: 'defaulted' } };
  return [
    { to: 'user', userId: v.passenger_id, type: 'BOOKING_DEFAULTED', params: { bookingId: v.id, debt: fromCents(debtCents) } },
    { to: 'user', userId: v.driver.id, type: 'DEPOSIT_RECEIVED', params: { bookingId: v.id } }, // the driver gets the forfeited deposit
    status,
  ];
}

// Reverses every completed, not yet reversed ledger row of these types of the booking, in one transaction with its audit row. No holds are touched; a
// balance may go negative (that is how reversals already work). Returns the reversal ids.
async function reverseRows(deps, adminId, bookingId, { types, action, reason, needsStatus }, now) {
  return retryOnDeadlock(() => withTransaction(deps.pool, async conn => {
    const b = await lockBooking(conn, bookingId);
    if (needsStatus && b.status !== needsStatus) throw new AppError('NOTHING_TO_REVERSE', `Only a booking that is ${needsStatus} has anything to reverse here.`, { status: b.status });
    const rows = await walletRepo.rowsForBooking(conn, bookingId, types);
    if (!rows.length) throw new AppError('NOTHING_TO_REVERSE', 'There is nothing left to reverse for this booking.');
    const reversalIds = [];
    try {
      for (const row of rows) reversalIds.push(await walletRepo.reverse(conn, { txId: row.id, adminId, note: reason, now }));
    } catch (err) {
      if (err && err.code === 'CONFLICT') throw new AppError('NOTHING_TO_REVERSE', 'This was already reversed.'); // someone else reversed a row a moment ago
      throw err;
    }
    await audit(conn, adminId, action, 'booking', bookingId, reason, now);
    return { reversalIds, passengerId: b.passenger_id, driverId: b.driver_id, rideId: b.ride_id };
  }));
}

// FR22 exception 2: the no-show was wrong. The passenger gets the deposit back, the driver gives it up.
async function reverseNoShow(deps, adminId, bookingId, { reason }, now) {
  const r = await reverseRows(deps, adminId, bookingId, { types: ['deposit_forfeit'], action: 'reverse_no_show_forfeit', reason, needsStatus: 'no_show' }, now);
  const params = { bookingId, rideId: r.rideId };
  return { result: { reversalIds: r.reversalIds }, notifications: [{ to: 'user', userId: r.passengerId, type: 'NO_SHOW_REVERSED', params }, { to: 'user', userId: r.driverId, type: 'NO_SHOW_REVERSED', params }] };
}

// FR18 exception: the cancellation was not late after all. The driver gets the compensation back.
async function reverseCompensation(deps, adminId, bookingId, { reason }, now) {
  const r = await reverseRows(deps, adminId, bookingId, { types: ['compensation'], action: 'reverse_compensation', reason }, now);
  return { result: { reversalIds: r.reversalIds }, notifications: [] };
}

// The fare was wrong or the trip is refunded (UC-20): the passenger's fare row and the driver's matching row, if there is one.
async function refundFare(deps, adminId, bookingId, { reason }, now) {
  const r = await reverseRows(deps, adminId, bookingId, { types: ['fare'], action: 'refund_fare', reason }, now);
  return { result: { reversalIds: r.reversalIds }, notifications: [{ to: 'user', userId: r.passengerId, type: 'FARE_REFUNDED', params: { bookingId, rideId: r.rideId } }] };
}

module.exports = { queue, getTicket, openEvidence, setStatus, merge, resolve, decideCash, reverseNoShow, reverseCompensation, refundFare };
