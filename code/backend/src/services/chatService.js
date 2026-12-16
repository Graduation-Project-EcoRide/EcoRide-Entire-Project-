// The per-booking chat between the passenger and the ride's driver (FR23, UC-20). It is open while the booking is `pending` or `accepted` (F54: from
// the request, so the driver can ask before answering, until the passenger boards, or the booking ends) and nobody else can read or write it. Messages are kept for one month (purge job, B26).
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const messageRepo = require('../db/messageRepo');
const userRepo = require('../db/userRepo');
const EVENTS = require('../sockets/events');
const { CHAT_MAX_CHARS } = require('../config/rules');

const PREVIEW_CHARS = 60;
// The booking statuses whose chat is open (F54). messageRepo.send and the booking serializer use the same rule.
const CHAT_OPEN = ['pending', 'accepted'];
const chars = s => Array.from(s);

// The booking and who the two people are. 404 for anyone who is neither its passenger nor its ride's driver (the booking is not confirmed to exist).
async function participants(pool, userId, bookingId) {
  const [rows] = await pool.query('SELECT b.id, b.status, b.passenger_id, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id = ?', [bookingId]);
  if (!rows.length || (rows[0].passenger_id !== userId && rows[0].driver_id !== userId)) throw new AppError('NOT_FOUND', 'Booking not found.');
  return rows[0];
}

const toMessage = (m, userId) => ({ id: m.id, senderId: m.sender_id, mine: m.sender_id === userId, body: m.body, sentAt: iso(m.sent_at) });

// Oldest first. `after` (a message id) returns only newer messages, for polling. Reading stays possible after the chat closes.
async function list(deps, userId, bookingId, { after, limit }) {
  const b = await participants(deps.pool, userId, bookingId);
  const rows = await messageRepo.listForBooking(deps.pool, bookingId, { after, limit });
  return { messages: rows.map(m => toMessage(m, userId)), chatOpen: CHAT_OPEN.includes(b.status) };
}

// Returns { message, notifications }. The body is already trimmed and not empty (the route checks); the length limit is checked here so the
// answer can say how long it was.
async function send(deps, userId, bookingId, body, now) {
  const b = await participants(deps.pool, userId, bookingId);
  const length = chars(body).length;
  if (length > CHAT_MAX_CHARS) throw new AppError('MESSAGE_TOO_LONG', `A message can have at most ${CHAT_MAX_CHARS} characters.`, { max: CHAT_MAX_CHARS, length });
  const id = await withTransaction(deps.pool, conn => messageRepo.send(conn, { bookingId, senderId: userId, body, now }));
  if (id === null) throw new AppError('CHAT_CLOSED', 'The chat is closed: it is open only while the booking is pending or accepted.', { status: b.status });

  const message = { id, senderId: userId, mine: true, body, sentAt: iso(now) };
  const shared = { id, senderId: userId, body, sentAt: message.sentAt };
  const otherId = userId === b.passenger_id ? b.driver_id : b.passenger_id;
  const sender = await userRepo.findById(deps.pool, userId);
  const room = uid => ({ to: 'room', room: `user:${uid}`, event: EVENTS.CHAT_MESSAGE, payload: { bookingId, message: shared } });
  return {
    message,
    notifications: [
      room(b.passenger_id), room(b.driver_id),
      { to: 'user', userId: otherId, type: 'CHAT_MESSAGE', params: { bookingId, senderName: sender.full_name, preview: chars(body).slice(0, PREVIEW_CHARS).join('') } },
    ],
  };
}

module.exports = { list, send };
