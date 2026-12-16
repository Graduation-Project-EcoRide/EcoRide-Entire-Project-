// Payment state of a completed booking (FR09, FR17, FR22, UC-05/06/08/09).
// payment_status: NULL (not completed) -> unpaid -> paid | disputed -> paid | defaulted.
//
// Every function is a conditional UPDATE whose WHERE names the allowed "from" states (0 rows = not allowed). Run inside withTransaction.
// The 1.00 deposit stays held for as long as a completed booking is unpaid or disputed (D11) and is released when it becomes paid
// (markPaid for cash, chargeFare for wallet) or forfeited when it defaults (walletRepo.recordDefault, see services/payments.js).
const { mapErrors } = require('./errors');
const walletRepo = require('./walletRepo');

const D = walletRepo.DEPOSIT_CENTS;
const METHODS = ['wallet', 'cash'];

// The passenger switches between wallet and cash until the booking is paid (UC-05 alt). Only for a booking that is still going to be
// paid: pending, accepted, on board, or completed and unpaid. Switching to wallet clears both cash confirmations (chk_booking_cash).
// Returns affectedRows.
async function changePaymentMethod(conn, id, method) {
  if (!METHODS.includes(method)) throw new RangeError(`method must be one of ${METHODS.join(', ')}`);
  const [r] = await mapErrors(() => conn.query(
    `UPDATE booking SET payment_method = ?,
        passenger_cash_confirmed_at = IF(? = 'wallet', NULL, passenger_cash_confirmed_at),
        driver_cash_confirmed_at = IF(? = 'wallet', NULL, driver_cash_confirmed_at)
     WHERE id = ? AND status IN ('pending','accepted','on_board','completed') AND (payment_status IS NULL OR payment_status = 'unpaid')`,
    [method, method, method, id]));
  return r.affectedRows;
}

// A wallet booking whose fare was just charged by walletRepo.chargeFare (which already released the hold). Returns affectedRows.
async function markWalletPaid(conn, id) {
  const [r] = await conn.query(
    "UPDATE booking SET payment_status = 'paid' WHERE id = ? AND status = 'completed' AND payment_method = 'wallet' AND payment_status = 'unpaid'", [id]);
  return r.affectedRows;
}

// Cash was handed over: paid, deposit released. Used when both sides confirm, after 24 h with no dispute (Phase 12), and when
// Support decides a disputed booking was paid. Returns affectedRows (0 = not an unpaid or disputed cash booking).
async function markPaid(conn, id) {
  const [rows] = await conn.query(
    "SELECT passenger_id FROM booking WHERE id = ? AND status = 'completed' AND payment_method = 'cash' AND payment_status IN ('unpaid','disputed') FOR UPDATE", [id]);
  if (!rows.length) return 0;
  await conn.query("UPDATE booking SET payment_status = 'paid' WHERE id = ?", [id]);
  await walletRepo.release(conn, rows[0].passenger_id, D);
  return 1;
}

async function confirmCash(conn, id, column, now) {
  const [r] = await conn.query(
    `UPDATE booking SET ${column} = ? WHERE id = ? AND status = 'completed' AND payment_method = 'cash' AND payment_status = 'unpaid' AND ${column} IS NULL`, [now, id]);
  if (r.affectedRows !== 1) return { changed: 0, paid: false };
  const [[b]] = await conn.query('SELECT passenger_cash_confirmed_at AS p, driver_cash_confirmed_at AS d FROM booking WHERE id = ?', [id]);
  const paid = b.p !== null && b.d !== null ? (await markPaid(conn, id)) === 1 : false; // both sides confirmed
  return { changed: 1, paid };
}

// The passenger says they paid. Returns { changed, paid }; paid is true when the driver had already confirmed.
const confirmCashByPassenger = (conn, id, now) => confirmCash(conn, id, 'passenger_cash_confirmed_at', now);
// The driver says the cash arrived. Returns { changed, paid }.
const confirmCashByDriver = (conn, id, now) => confirmCash(conn, id, 'driver_cash_confirmed_at', now);

// Passenger confirmed, driver did not (FR22 exception). Returns affectedRows. The hold stays until Support decides.
// services/payments.js disputeCash() also creates the cash_dispute ticket in the same transaction.
async function markDisputed(conn, id) {
  const [r] = await conn.query(
    `UPDATE booking SET payment_status = 'disputed'
     WHERE id = ? AND status = 'completed' AND payment_status = 'unpaid' AND passenger_cash_confirmed_at IS NOT NULL AND driver_cash_confirmed_at IS NULL`, [id]);
  return r.affectedRows;
}

// Unpaid for 24 h, or Support decides: defaulted. Returns affectedRows. The money side is walletRepo.recordDefault (services/payments.js).
async function markDefaulted(conn, id) {
  const [r] = await conn.query(
    "UPDATE booking SET payment_status = 'defaulted' WHERE id = ? AND status = 'completed' AND payment_status IN ('unpaid','disputed')", [id]);
  return r.affectedRows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Due lists for the scheduled jobs. `cutoff` is now minus 24 hours (computed by the job).
// ---------------------------------------------------------------------------------------------------------------------

// Completed, unpaid bookings that have waited 24 hours (default candidates). A cash booking whose passenger already confirmed is
// left to listCashAutoPaidDue: the passenger says it was paid, and 24 hours of driver silence means paid, not default.
async function listUnpaidDue(conn, cutoff) {
  const [rows] = await conn.query(
    `SELECT id FROM booking WHERE status = 'completed' AND payment_status = 'unpaid' AND completed_at <= ?
       AND NOT (payment_method = 'cash' AND passenger_cash_confirmed_at IS NOT NULL) ORDER BY completed_at, id`, [cutoff]);
  return rows.map(r => r.id);
}

// Cash bookings the passenger confirmed 24 hours ago and the driver never answered (and never disputed): paid.
async function listCashAutoPaidDue(conn, cutoff) {
  const [rows] = await conn.query(
    `SELECT id FROM booking WHERE status = 'completed' AND payment_method = 'cash' AND payment_status = 'unpaid'
       AND passenger_cash_confirmed_at <= ? AND driver_cash_confirmed_at IS NULL ORDER BY passenger_cash_confirmed_at, id`, [cutoff]);
  return rows.map(r => r.id);
}

// A passenger's completed, unpaid WALLET bookings, oldest first, locked (SELECT ... FOR UPDATE). Used when a top-up is approved, so the
// booking locks are taken before the wallet locks, the same order as everywhere else (booking -> user).
async function lockUnpaidWalletBookings(conn, userId) {
  const [rows] = await conn.query(
    `SELECT id FROM booking WHERE passenger_id = ? AND status = 'completed' AND payment_method = 'wallet' AND payment_status = 'unpaid'
     ORDER BY completed_at, id FOR UPDATE`, [userId]);
  return rows.map(r => r.id);
}

module.exports = { changePaymentMethod, markWalletPaid, markPaid, confirmCashByPassenger, confirmCashByDriver, markDisputed, markDefaulted, listUnpaidDue, listCashAutoPaidDue, lockUnpaidWalletBookings };
