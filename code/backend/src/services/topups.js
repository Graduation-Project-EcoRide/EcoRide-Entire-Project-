// Top-up approval as the Finance admin does it (FR03, UC-17): approve the top-up, recover any debt, then use the new balance to pay the
// passenger's unpaid wallet bookings. Run inside withTransaction. Lock order: bookings -> top-up row -> users (see db/bookingRepo.js).
const walletRepo = require('../db/walletRepo');
const paymentRepo = require('../db/paymentRepo');
const { payWalletBooking } = require('./payments');

// 1. Approves the pending top-up (walletRepo.approveTopup, which also recovers the passenger's debt for the drivers they defaulted on).
// 2. Then tries payWalletBooking for that passenger's unpaid wallet bookings, OLDEST FIRST, and stops at the first one the balance cannot
//    cover: the balance has run out, and a newer booking must not jump the queue.
// Returns null if the top-up is not pending; otherwise { approval, paidBookingIds, stoppedAtBookingId }.
async function approveTopupAndSettle(conn, txId, adminId, now) {
  const [found] = await conn.query("SELECT user_id FROM wallet_transaction WHERE id = ? AND type = 'topup' AND status = 'pending'", [txId]);
  if (!found.length) return null;
  const bookingIds = await paymentRepo.lockUnpaidWalletBookings(conn, found[0].user_id); // booking locks first
  const approval = await walletRepo.approveTopup(conn, txId, adminId, now);
  if (!approval) return null; // someone else approved it in between
  const paidBookingIds = [];
  let stoppedAtBookingId = null;
  for (const bookingId of bookingIds) {
    const attempt = await payWalletBooking(conn, { bookingId, now });
    if (!attempt) continue; // no longer an unpaid wallet booking
    if (!attempt.paid) { stoppedAtBookingId = bookingId; break; }
    paidBookingIds.push(bookingId);
  }
  return { approval, paidBookingIds, stoppedAtBookingId };
}

module.exports = { approveTopupAndSettle };
