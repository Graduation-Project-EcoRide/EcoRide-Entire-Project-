// The wallet ledger: every money movement in the system goes through this module (FR03, FR09, FR17, FR18, FR22, UC-17, UC-21, NFR07).
//
// How it works
//  - `wallet_transaction` is an append-only ledger (signed amounts). `user.wallet_balance` and `user.held_balance` are caches that
//    change in the same statement/transaction as the ledger rows, so checks.sql can always prove balance = sum of completed rows.
//  - All amounts in JavaScript are INTEGER CENTS. SQL gets them as CAST(? AS DECIMAL(10,2)), never as a float.
//  - D is the fixed deposit (DEPOSIT_JOD, 1.00). C is the commission_per_ride setting, read when it is charged.
//  - Rules that protect money are conditional UPDATEs; affectedRows === 0 means the rule said no.
//  - Functions that change more than one row must run inside withTransaction (db/tx.js). They never open one themselves.
//  - This module only moves money and holds. Booking and payment status changes belong to the booking repository.
const rules = require('../config/rules');
const { toCents, fromCents } = require('./money');
const { mapErrors } = require('./errors');
const settingRepo = require('./settingRepo');

const D = toCents(rules.DEPOSIT_JOD);
const LATE_COMPENSATION = toCents(rules.LATE_COMPENSATION);
const TYPES = ['topup', 'withdrawal', 'fare', 'deposit_forfeit', 'compensation', 'commission', 'debt_recovery', 'reversal'];
const DEC = 'CAST(? AS DECIMAL(10,2))';

class LedgerError extends Error {
  constructor(code, message) { super(message || code); this.name = 'LedgerError'; this.code = code; }
}

function assertCents(n, what, { positive = true } = {}) {
  if (!Number.isSafeInteger(n)) throw new TypeError(`${what} must be an integer number of cents`);
  if (positive && n <= 0) throw new RangeError(`${what} must be greater than zero`);
  return n;
}
const dec = cents => fromCents(cents);

// The completed ledger rows of these types for a booking that nobody has reversed yet, by id, locked (SELECT ... FOR UPDATE). Support uses it to
// reverse a forfeit, a compensation or a fare (FR18, FR22). A reversal row itself is never returned.
async function rowsForBooking(conn, bookingId, types) {
  if (!Array.isArray(types) || !types.length) throw new TypeError('types must be a non-empty array');
  const [rows] = await conn.query(
    `SELECT t.id, t.user_id, t.type, t.amount FROM wallet_transaction t
     WHERE t.booking_id = ? AND t.type IN (?) AND t.status = 'completed'
       AND NOT EXISTS (SELECT 1 FROM wallet_transaction r WHERE r.reverses_id = t.id)
     ORDER BY t.id FOR UPDATE`, [bookingId, types]);
  return rows;
}

async function rideOfBooking(conn, bookingId) {
  const [rows] = await conn.query('SELECT ride_id FROM booking WHERE id = ?', [bookingId]);
  if (!rows.length) throw new LedgerError('BOOKING_NOT_FOUND', `Booking ${bookingId} does not exist`);
  return rows[0].ride_id;
}

// Inserts one ledger row. Does NOT touch the cached balances.
async function insertRow(conn, r) {
  const cols = ['user_id', 'ride_id', 'booking_id', 'type', 'amount', 'status', 'cliq_reference', 'cliq_transfer_at', 'proof_path', 'payout_name', 'payout_alias', 'reverses_id', 'processed_by', 'note'];
  const vals = [r.userId, r.rideId ?? null, r.bookingId ?? null, r.type, dec(r.amountCents), r.status || 'completed', r.cliqReference ?? null, r.cliqTransferAt ?? null, r.proofPath ?? null,
    r.payoutName ?? null, r.payoutAlias ?? null, r.reversesId ?? null, r.processedBy ?? null, r.note ?? null];
  if (r.now) { cols.push('created_at'); vals.push(r.now); }
  const [res] = await mapErrors(() => conn.query(`INSERT INTO wallet_transaction (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals));
  return res.insertId;
}

async function addToBalance(conn, userId, cents) {
  const [r] = await conn.query(`UPDATE \`user\` SET wallet_balance = wallet_balance + ${DEC} WHERE id = ?`, [dec(cents), userId]);
  if (r.affectedRows !== 1) throw new LedgerError('USER_NOT_FOUND', `User ${userId} does not exist`);
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Posting and holds
// ---------------------------------------------------------------------------------------------------------------------

// Generic ledger entry. A `completed` row also changes wallet_balance by its amount (a pending row changes nothing).
// The CHECK constraints refuse impossible rows (INVALID_STATE); a duplicate CliQ reference or reversal gives CONFLICT.
async function post(conn, { userId, type, amountCents, status = 'completed', rideId, bookingId, note, processedBy, reversesId, cliqReference, cliqTransferAt, proofPath, payoutName, payoutAlias, now }) {
  if (!TYPES.includes(type)) throw new RangeError(`type must be one of ${TYPES.join(', ')}`);
  assertCents(amountCents, 'amountCents', { positive: false });
  const id = await insertRow(conn, { userId, rideId, bookingId, type, amountCents, status, note, processedBy, reversesId, cliqReference, cliqTransferAt, proofPath, payoutName, payoutAlias, now });
  if (status === 'completed') await addToBalance(conn, userId, amountCents);
  return id;
}

// Reserves `amountCents` of the user's available balance. Succeeds only for an active user with a non-negative balance and enough
// available money (wallet - held). Returns true or false.
async function hold(conn, userId, amountCents) {
  assertCents(amountCents, 'amountCents');
  const [r] = await conn.query(
    `UPDATE \`user\` SET held_balance = held_balance + ${DEC}
     WHERE id = ? AND status = 'active' AND wallet_balance >= 0 AND wallet_balance - held_balance >= ${DEC}`,
    [dec(amountCents), userId, dec(amountCents)]);
  return r.affectedRows === 1;
}

// Gives a hold back. Throws if there is less than that on hold: that would be a bug, not a business rule.
async function release(conn, userId, amountCents) {
  assertCents(amountCents, 'amountCents');
  const [r] = await conn.query(`UPDATE \`user\` SET held_balance = held_balance - ${DEC} WHERE id = ? AND held_balance >= ${DEC}`, [dec(amountCents), userId, dec(amountCents)]);
  if (r.affectedRows !== 1) throw new LedgerError('HOLD_UNDERFLOW', `User ${userId} has less than ${dec(amountCents)} on hold`);
}

async function getBalances(conn, userId) {
  const [rows] = await conn.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [userId]);
  if (!rows.length) return null;
  const balanceCents = toCents(rows[0].wallet_balance), heldCents = toCents(rows[0].held_balance);
  return { balanceCents, heldCents, availableCents: balanceCents - heldCents };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Booking money
// ---------------------------------------------------------------------------------------------------------------------

// Wallet fare paid: passenger fare -F, driver fare +F, passenger hold -D, in one conditional statement.
// Returns false (and changes nothing) when the passenger cannot pay (UC-05 5a.1): the money not held for other bookings, plus
// this booking's own deposit, must cover the fare. The booking then stays unpaid and the hold stays.
async function chargeFare(conn, { passengerId, driverId, bookingId, fareCents, now }) {
  assertCents(fareCents, 'fareCents', { positive: false });
  if (fareCents < 0) throw new RangeError('fareCents cannot be negative');
  const [r] = await conn.query(
    `UPDATE \`user\` SET wallet_balance = wallet_balance - ${DEC}, held_balance = held_balance - ${DEC}
     WHERE id = ? AND held_balance >= ${DEC} AND wallet_balance >= ${DEC} AND wallet_balance - held_balance + ${DEC} >= ${DEC}`,
    [dec(fareCents), dec(D), passengerId, dec(D), dec(fareCents), dec(D), dec(fareCents)]);
  if (r.affectedRows !== 1) return false;
  if (fareCents > 0) {
    const rideId = await rideOfBooking(conn, bookingId);
    await insertRow(conn, { userId: passengerId, rideId, bookingId, type: 'fare', amountCents: -fareCents, now });
    await insertRow(conn, { userId: driverId, rideId, bookingId, type: 'fare', amountCents: fareCents, now });
    await addToBalance(conn, driverId, fareCents);
  }
  return true;
}

// Deposit forfeit (late passenger cancel, no-show, default): passenger deposit_forfeit -D, driver +D, passenger hold -D.
// Only the hold is checked, not the balance: the deposit was reserved when the hold was placed, and the wallet may since have
// gone negative through an earlier default.
async function forfeitDeposit(conn, { passengerId, driverId, bookingId, now }) {
  const [r] = await conn.query(
    `UPDATE \`user\` SET wallet_balance = wallet_balance - ${DEC}, held_balance = held_balance - ${DEC} WHERE id = ? AND held_balance >= ${DEC}`,
    [dec(D), dec(D), passengerId, dec(D)]);
  if (r.affectedRows !== 1) throw new LedgerError('HOLD_UNDERFLOW', `User ${passengerId} has no deposit on hold for booking ${bookingId}`);
  const rideId = await rideOfBooking(conn, bookingId);
  await insertRow(conn, { userId: passengerId, rideId, bookingId, type: 'deposit_forfeit', amountCents: -D, now });
  await insertRow(conn, { userId: driverId, rideId, bookingId, type: 'deposit_forfeit', amountCents: D, now });
  await addToBalance(conn, driverId, D);
}

// Late driver cancel or removal, for one affected accepted passenger: driver compensation -1.00, passenger +1.00, passenger hold -D.
async function payCompensation(conn, { driverId, passengerId, bookingId, now }) {
  const rideId = await rideOfBooking(conn, bookingId);
  await release(conn, passengerId, D);
  await insertRow(conn, { userId: driverId, rideId, bookingId, type: 'compensation', amountCents: -LATE_COMPENSATION, now });
  await insertRow(conn, { userId: passengerId, rideId, bookingId, type: 'compensation', amountCents: LATE_COMPENSATION, now });
  await addToBalance(conn, driverId, -LATE_COMPENSATION);
  await addToBalance(conn, passengerId, LATE_COMPENSATION);
}

// Commission for a completed ride: driver commission -C (the setting at this moment), with ride_id, but never more than
// RIDE_FEE_CAP_PERCENT of the fares the ride earned (`faresCents`, F56; rounded down to the cent), so the commission never takes
// most of what a short ride paid the driver. A second call for the same ride gives CONFLICT (uq_wt_commission_ride). Returns the
// amount charged, in cents (0: nothing charged, no row).
async function chargeCommission(conn, { driverId, rideId, faresCents, now }) {
  if (!Number.isSafeInteger(faresCents) || faresCents < 0) throw new TypeError('faresCents must be the integer cents the ride earned');
  const cents = Math.min(toCents(await settingRepo.get(conn, 'commission_per_ride')), Math.floor((faresCents * rules.RIDE_FEE_CAP_PERCENT) / 100));
  if (cents <= 0) return 0;
  await insertRow(conn, { userId: driverId, rideId, type: 'commission', amountCents: -cents, now });
  await addToBalance(conn, driverId, -cents);
  return cents;
}

// Default (24 h unpaid, or Support decides): the forfeit rows, plus passenger fare -max(F - D, 0). The driver is not credited for the
// fare yet (debt recovery pays that out later). Returns the debt in cents (0 when the deposit covered the fare).
async function recordDefault(conn, { passengerId, driverId, bookingId, fareCents, now }) {
  assertCents(fareCents, 'fareCents', { positive: false });
  await forfeitDeposit(conn, { passengerId, driverId, bookingId, now });
  const debt = Math.max(fareCents - D, 0);
  if (debt > 0) {
    const rideId = await rideOfBooking(conn, bookingId);
    await insertRow(conn, { userId: passengerId, rideId, bookingId, type: 'fare', amountCents: -debt, now });
    await addToBalance(conn, passengerId, -debt);
  }
  return debt;
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Top-ups
// ---------------------------------------------------------------------------------------------------------------------

// A pending top-up (no balance change). A CliQ reference that is pending or completed gives CONFLICT (uq_wt_live_cliq_reference,
// FR03 exception 1); a rejected one may be submitted again (O14).
async function submitTopup(conn, { userId, amountCents, cliqReference, cliqTransferAt, proofPath, now }) {
  assertCents(amountCents, 'amountCents');
  return insertRow(conn, { userId, type: 'topup', amountCents, status: 'pending', cliqReference, cliqTransferAt, proofPath, now });
}

// Approve a pending top-up: completed, balance + A, then debt recovery (rules below). Returns null if the top-up is not pending.
// Debt recovery: if the balance B before approval is negative, R = min(A, -B) is paid to the drivers of the passenger's defaulted
// bookings, oldest first. For each booking, outstanding = max(F - D, 0) - (debt_recovery already credited), and the driver gets
// min(outstanding, R left). The passenger is not debited again: the debt was already charged when the booking defaulted.
async function approveTopup(conn, txId, adminId, now) {
  const [found] = await conn.query("SELECT user_id, amount FROM wallet_transaction WHERE id = ? AND type = 'topup' AND status = 'pending' FOR UPDATE", [txId]);
  if (!found.length) return null;
  const userId = found[0].user_id;
  const amountCents = toCents(found[0].amount);
  const [[u]] = await conn.query('SELECT wallet_balance FROM `user` WHERE id = ? FOR UPDATE', [userId]);
  const before = toCents(u.wallet_balance);
  const [upd] = await conn.query("UPDATE wallet_transaction SET status = 'completed', processed_by = ? WHERE id = ? AND status = 'pending'", [adminId, txId]);
  if (upd.affectedRows !== 1) return null;
  await addToBalance(conn, userId, amountCents);

  const recovered = [];
  let left = before < 0 ? Math.min(amountCents, -before) : 0;
  if (left > 0) {
    const [bookings] = await conn.query(
      `SELECT b.id, b.ride_id, r.driver_id, b.fare,
              COALESCE((SELECT SUM(t.amount) FROM wallet_transaction t WHERE t.booking_id = b.id AND t.type = 'debt_recovery' AND t.status = 'completed'), 0) AS recovered
       FROM booking b JOIN ride r ON r.id = b.ride_id
       WHERE b.passenger_id = ? AND b.payment_status = 'defaulted'
       ORDER BY b.completed_at, b.id`, [userId]);
    for (const b of bookings) {
      if (left <= 0) break;
      const outstanding = Math.max(toCents(b.fare) - D, 0) - toCents(b.recovered);
      const credit = Math.min(outstanding, left);
      if (credit <= 0) continue;
      await insertRow(conn, { userId: b.driver_id, rideId: b.ride_id, bookingId: b.id, type: 'debt_recovery', amountCents: credit, processedBy: adminId, note: `Recovered from top-up ${txId}`, now });
      await addToBalance(conn, b.driver_id, credit);
      recovered.push({ bookingId: b.id, driverId: b.driver_id, cents: credit });
      left -= credit;
    }
  }
  return { userId, amountCents, recovered, recoveredCents: recovered.reduce((s, x) => s + x.cents, 0) };
}

// Reject a pending top-up with a note. Returns affectedRows (0 = not a pending top-up).
async function rejectTopup(conn, txId, adminId, note) {
  if (typeof note !== 'string' || note.trim() === '') throw new RangeError('A rejection needs a note');
  const [r] = await conn.query("UPDATE wallet_transaction SET status = 'rejected', processed_by = ?, note = ? WHERE id = ? AND type = 'topup' AND status = 'pending'", [adminId, note, txId]);
  return r.affectedRows;
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. Withdrawals (UC-21)
// ---------------------------------------------------------------------------------------------------------------------

// Withdrawable amount: approved drivers get the whole available balance (wallet - held); passengers keep D back.
// Holds the amount and inserts a pending withdrawal -W in one go. Returns the transaction id, or null if the amount is too high.
async function requestWithdrawal(conn, { userId, amountCents, payoutName, payoutAlias, isApprovedDriver = false, now }) {
  assertCents(amountCents, 'amountCents');
  const reserve = isApprovedDriver ? 0 : D;
  const [r] = await conn.query(
    `UPDATE \`user\` SET held_balance = held_balance + ${DEC}
     WHERE id = ? AND status = 'active' AND wallet_balance >= 0 AND wallet_balance - held_balance - ${DEC} >= ${DEC}`,
    [dec(amountCents), userId, dec(reserve), dec(amountCents)]);
  if (r.affectedRows !== 1) return null;
  return insertRow(conn, { userId, type: 'withdrawal', amountCents: -amountCents, status: 'pending', payoutName, payoutAlias, now });
}

async function lockPendingWithdrawal(conn, txId) {
  const [rows] = await conn.query("SELECT user_id, amount FROM wallet_transaction WHERE id = ? AND type = 'withdrawal' AND status = 'pending' FOR UPDATE", [txId]);
  return rows.length ? { userId: rows[0].user_id, cents: -toCents(rows[0].amount) } : null;
}

// Finance paid it out: completed, balance - W, hold - W. Returns false if it is not a pending withdrawal.
async function completeWithdrawal(conn, txId, adminId) {
  const w = await lockPendingWithdrawal(conn, txId);
  if (!w) return false;
  const [u] = await conn.query(
    `UPDATE \`user\` SET wallet_balance = wallet_balance - ${DEC}, held_balance = held_balance - ${DEC} WHERE id = ? AND held_balance >= ${DEC} AND wallet_balance >= ${DEC}`,
    [dec(w.cents), dec(w.cents), w.userId, dec(w.cents), dec(w.cents)]);
  if (u.affectedRows !== 1) throw new LedgerError('HOLD_UNDERFLOW', `User ${w.userId} cannot cover withdrawal ${txId}`);
  await conn.query("UPDATE wallet_transaction SET status = 'completed', processed_by = ? WHERE id = ?", [adminId, txId]);
  return true;
}

// Finance refused it: rejected with a note, hold - W (the money becomes available again). Returns false if not pending.
async function rejectWithdrawal(conn, txId, adminId, note) {
  if (typeof note !== 'string' || note.trim() === '') throw new RangeError('A rejection needs a note');
  const w = await lockPendingWithdrawal(conn, txId);
  if (!w) return false;
  await release(conn, w.userId, w.cents);
  await conn.query("UPDATE wallet_transaction SET status = 'rejected', processed_by = ?, note = ? WHERE id = ?", [adminId, note, txId]);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. Corrections and lists
// ---------------------------------------------------------------------------------------------------------------------

// Corrections are new rows, never edits. Reverses one completed row: a reversal row with the opposite amount, the same user,
// ride and booking, the admin and a note; the balance moves back. A second reversal of the same row gives CONFLICT.
// Holds are not touched. A compensation is two rows (driver and passenger): reverse each. Returns the reversal id.
async function reverse(conn, { txId, adminId, note, now }) {
  if (typeof note !== 'string' || note.trim() === '') throw new RangeError('A reversal needs a note');
  const [rows] = await conn.query('SELECT * FROM wallet_transaction WHERE id = ? FOR UPDATE', [txId]);
  if (!rows.length) throw new LedgerError('NOT_FOUND', `Transaction ${txId} does not exist`);
  const orig = rows[0];
  if (orig.status !== 'completed') throw new LedgerError('NOT_REVERSIBLE', 'Only a completed transaction can be reversed');
  if (orig.type === 'reversal') throw new LedgerError('NOT_REVERSIBLE', 'A reversal cannot be reversed');
  const cents = -toCents(orig.amount);
  const id = await insertRow(conn, { userId: orig.user_id, rideId: orig.ride_id, bookingId: orig.booking_id, type: 'reversal', amountCents: cents, reversesId: txId, processedBy: adminId, note, now });
  await addToBalance(conn, orig.user_id, cents);
  return id;
}

// One ledger row by id, or null.
async function findById(conn, id) {
  const [rows] = await conn.query('SELECT * FROM wallet_transaction WHERE id = ?', [id]);
  return rows[0] || null;
}

// A user's ledger, newest first.
async function listForUser(conn, userId, { limit = 50, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    'SELECT id, ride_id, booking_id, type, amount, status, cliq_reference, reverses_id, processed_by, note, created_at FROM wallet_transaction WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?',
    [userId, lim, off]);
  return rows;
}

// Finance queue (UC-17): pending top-ups or withdrawals, oldest first, with the user's name, phone and balances.
async function queue(conn, type) {
  if (type !== 'topup' && type !== 'withdrawal') throw new RangeError("type must be 'topup' or 'withdrawal'");
  const [rows] = await conn.query(
    `SELECT t.id, t.user_id, t.type, t.amount, t.cliq_reference, t.cliq_transfer_at, t.proof_path, t.payout_name, t.payout_alias, t.created_at,
            u.full_name, u.phone, u.wallet_balance, u.held_balance
     FROM wallet_transaction t JOIN \`user\` u ON u.id = t.user_id
     WHERE t.status = 'pending' AND t.type = ? ORDER BY t.created_at, t.id`, [type]);
  return rows;
}

// Ledger search for Finance (UC-17), newest first, with the user's name and phone. Filters: userId, type, status, from (inclusive), to (exclusive).
async function search(conn, { userId, type, status, from, to, limit = 20, offset = 0 } = {}) {
  const where = [], params = [];
  const add = (cond, v) => { if (v !== undefined && v !== null) { where.push(cond); params.push(v); } };
  add('t.user_id = ?', userId);
  add('t.type = ?', type);
  add('t.status = ?', status);
  add('t.created_at >= ?', from);
  add('t.created_at < ?', to);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT t.id, t.user_id, t.ride_id, t.booking_id, t.type, t.amount, t.status, t.cliq_reference, t.reverses_id, t.processed_by, t.note, t.created_at,
            u.full_name, u.phone
     FROM wallet_transaction t JOIN \`user\` u ON u.id = t.user_id${where.length ? ' WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`, [...params, lim, off]);
  return rows;
}

// Finance pays out a BANNED user's whole positive balance (FR02, F9): the wallet is frozen by the ban, so the user cannot withdraw themselves.
// Allowed only for a banned user with nothing held. One conditional UPDATE takes the money, then a completed withdrawal row is written.
// Returns the transaction id, or null when the user is not banned, has money on hold, or the balance is not exactly amountCents (or not above 0).
async function adminPayout(conn, { userId, amountCents, payoutName, payoutAlias, adminId, note, now }) {
  assertCents(amountCents, 'amountCents');
  const [r] = await conn.query(
    `UPDATE \`user\` SET wallet_balance = wallet_balance - ${DEC}
     WHERE id = ? AND status = 'banned' AND held_balance = 0 AND wallet_balance > 0 AND wallet_balance = ${DEC}`, [dec(amountCents), userId, dec(amountCents)]);
  if (r.affectedRows !== 1) return null;
  return insertRow(conn, { userId, type: 'withdrawal', amountCents: -amountCents, status: 'completed', payoutName, payoutAlias, processedBy: adminId, note, now });
}

module.exports = {
  rowsForBooking,
  search, adminPayout, post, hold, release, getBalances,
  chargeFare, forfeitDeposit, payCompensation, chargeCommission, recordDefault,
  submitTopup, approveTopup, rejectTopup,
  requestWithdrawal, completeWithdrawal, rejectWithdrawal,
  reverse, listForUser, queue, findById,
  LedgerError, DEPOSIT_CENTS: D,
};
