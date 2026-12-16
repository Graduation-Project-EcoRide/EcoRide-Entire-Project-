// In-trip chat between a booking's passenger and the ride's driver (FR12, UC-20). Messages are kept for one month (CHAT_RETENTION_MONTHS).
const { CHAT_MAX_CHARS } = require('../config/rules');

// Characters as MySQL counts them (code points), so an emoji is one character.
const length = s => Array.from(s).length;

// Sends one message. An INSERT ... SELECT, so it succeeds only if the booking is pending or accepted (F54) AND the sender is the booking's passenger
// or the ride's driver. Returns the new id, or null (nothing is written). The body must be 1 to 1000 characters.
async function send(conn, { bookingId, senderId, body, now }) {
  if (typeof body !== 'string' || body.trim() === '') throw new RangeError('A message cannot be empty');
  if (length(body) > CHAT_MAX_CHARS) throw new RangeError(`A message can be at most ${CHAT_MAX_CHARS} characters`);
  const [r] = await conn.query(
    `INSERT INTO message (booking_id, sender_id, body${now ? ', sent_at' : ''})
     SELECT b.id, ?, ?${now ? ', ?' : ''}
     FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE b.id = ? AND b.status IN ('pending', 'accepted') AND (b.passenger_id = ? OR r.driver_id = ?)`,
    [senderId, body, ...(now ? [now] : []), bookingId, senderId, senderId]);
  return r.affectedRows === 1 ? r.insertId : null;
}

// A booking's messages, oldest first. `after` (a message id) returns only newer ones, for polling.
async function listForBooking(conn, bookingId, { after = 0, limit = 200 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 500);
  const [rows] = await conn.query(
    'SELECT id, booking_id, sender_id, body, sent_at FROM message WHERE booking_id = ? AND id > ? ORDER BY sent_at, id LIMIT ?', [bookingId, after, lim]);
  return rows;
}

// Deletes messages sent before `cutoff` (the monthly purge, Phase 12). Returns the number deleted.
async function purgeOlderThan(conn, cutoff) {
  const [r] = await conn.query('DELETE FROM message WHERE sent_at < ?', [cutoff]);
  return r.affectedRows;
}

module.exports = { send, listForBooking, purgeOlderThan };
