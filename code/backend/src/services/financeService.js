// The Finance admin's work (UC-17, FR02, FR03, FR04, F9, F10): the top-up and withdrawal queues, decisions, reversals, the ledger search and
// the payout of a banned user's balance. Every decision runs in ONE transaction with its audit row, and the people concerned are told only
// after it commits. Money moves only through walletRepo and the existing services; nothing here writes the ledger by hand.
const { AppError } = require('../lib/errors');
const { iso } = require('../lib/serialize');
const { fromCents, toCents } = require('../db/money');
const { reasonText } = require('../lib/reasons');
const { withTransaction } = require('../db/tx');
const walletRepo = require('../db/walletRepo');
const auditRepo = require('../db/auditRepo');
const { approveTopupAndSettle } = require('./topups');
const { TOPUP_TARGET_HOURS } = require('../config/rules');
const EVENTS = require('../sockets/events');

const ageMinutes = (createdAt, now) => Math.max(Math.floor((now.getTime() - new Date(createdAt).getTime()) / 60000), 0);
const toUserBrief = r => ({ id: r.user_id, fullName: r.full_name, phone: r.phone, balance: fromCents(toCents(r.wallet_balance)), held: fromCents(toCents(r.held_balance)) });
const audit = (conn, adminId, action, targetType, targetId, reason, now) => auditRepo.record(conn, { adminId, action, targetType, targetId, reason, now });

// The row, or 404 when there is none or it is not of the expected kind. A row that is not pending is a 409 for the caller to raise.
async function findOfType(conn, id, type) {
  const row = await walletRepo.findById(conn, id);
  if (!row || row.type !== type) throw new AppError('NOT_FOUND', `There is no ${type} with this id.`);
  return row;
}
const notPending = () => new AppError('NOT_PENDING', 'This request was already decided.');

// ---------------------------------------------------------------------------------------------------------------------
// Top-ups
// ---------------------------------------------------------------------------------------------------------------------

// Pending top-ups, oldest first. `overdue` marks the ones past the 4-hour target.
async function topupQueue(deps, now) {
  const rows = await walletRepo.queue(deps.pool, 'topup');
  return rows.map(r => {
    const age = ageMinutes(r.created_at, now);
    return {
      id: r.id, user: toUserBrief(r), amount: fromCents(toCents(r.amount)), cliqReference: r.cliq_reference, transferAt: iso(r.cliq_transfer_at),
      submittedAt: iso(r.created_at), ageMinutes: age, overdue: age > TOPUP_TARGET_HOURS * 60, proofUrl: `/api/v1/admin/finance/topups/${r.id}/proof`,
    };
  });
}

async function openProof(deps, id) {
  const row = await findOfType(deps.pool, id, 'topup');
  if (!row.proof_path) throw new AppError('NOT_FOUND', 'This top-up has no proof.');
  return deps.files.open(row.proof_path);
}

// Approves a top-up: any negative balance is settled first (the drivers of defaulted bookings are paid), the user's unpaid wallet bookings are
// then paid oldest first, and the rest stays in the wallet (services/topups.js).
async function approveTopup(deps, adminId, id, now) {
  const out = await withTransaction(deps.pool, async conn => {
    const row = await findOfType(conn, id, 'topup');
    if (row.status !== 'pending') throw notPending();
    const r = await approveTopupAndSettle(conn, id, adminId, now);
    if (!r) throw notPending(); // decided by someone else a moment ago
    await audit(conn, adminId, 'approve_topup', 'wallet_transaction', id, null, now);
    let paid = [];
    if (r.paidBookingIds.length) {
      const [rows] = await conn.query('SELECT b.id, b.passenger_id, b.fare, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id IN (?) ORDER BY b.id', [r.paidBookingIds]);
      paid = rows;
    }
    return { r, paid };
  });
  const { r, paid } = out;
  const notifications = [{ to: 'user', userId: r.approval.userId, type: 'TOPUP_APPROVED', params: { amount: fromCents(r.approval.amountCents) } }];
  for (const rec of r.approval.recovered) notifications.push({ to: 'user', userId: rec.driverId, type: 'DEBT_RECOVERED', params: { amount: fromCents(rec.cents) } });
  for (const b of paid) {
    const params = { bookingId: b.id, fare: fromCents(toCents(b.fare)) };
    notifications.push({ to: 'user', userId: b.passenger_id, type: 'FARE_PAID', params }, { to: 'user', userId: b.driver_id, type: 'FARE_PAID', params });
    notifications.push({ to: 'room', room: `user:${b.passenger_id}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId: b.id, status: 'completed', paymentStatus: 'paid' } });
  }
  return {
    result: {
      transactionId: id, userId: r.approval.userId, amount: fromCents(r.approval.amountCents),
      recovered: r.approval.recovered.map(x => ({ bookingId: x.bookingId, driverId: x.driverId, amount: fromCents(x.cents) })),
      paidBookingIds: r.paidBookingIds, stoppedAtBookingId: r.stoppedAtBookingId,
    },
    notifications,
  };
}

async function rejectTopup(deps, adminId, id, { reasonCode, note }, now) {
  const reason = reasonText(reasonCode, note);
  const userId = await withTransaction(deps.pool, async conn => {
    const row = await findOfType(conn, id, 'topup');
    if (row.status !== 'pending') throw notPending();
    if ((await walletRepo.rejectTopup(conn, id, adminId, reason)) !== 1) throw notPending();
    await audit(conn, adminId, 'reject_topup', 'wallet_transaction', id, reason, now);
    return row.user_id;
  });
  return { result: { transactionId: id, status: 'rejected' }, notifications: [{ to: 'user', userId, type: 'TOPUP_REJECTED', params: { reason } }] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Withdrawals
// ---------------------------------------------------------------------------------------------------------------------

async function withdrawalQueue(deps, now) {
  const rows = await walletRepo.queue(deps.pool, 'withdrawal');
  return rows.map(r => ({
    id: r.id, user: toUserBrief(r), amount: fromCents(-toCents(r.amount)), payoutName: r.payout_name, payoutAlias: r.payout_alias,
    requestedAt: iso(r.created_at), ageMinutes: ageMinutes(r.created_at, now),
  }));
}

// The money was sent by CliQ: the withdrawal completes (balance and hold go down by the amount).
async function completeWithdrawal(deps, adminId, id, now) {
  const row = await withTransaction(deps.pool, async conn => {
    const found = await findOfType(conn, id, 'withdrawal');
    if (found.status !== 'pending') throw notPending();
    if (!(await walletRepo.completeWithdrawal(conn, id, adminId))) throw notPending();
    await audit(conn, adminId, 'complete_withdrawal', 'wallet_transaction', id, null, now);
    return found;
  });
  const amount = fromCents(-toCents(row.amount));
  return { result: { transactionId: id, status: 'completed', amount }, notifications: [{ to: 'user', userId: row.user_id, type: 'WITHDRAWAL_COMPLETED', params: { amount } }] };
}

// Finance refuses (for example a name mismatch): rejected with the reason, the hold is released.
async function rejectWithdrawal(deps, adminId, id, reason, now) {
  const row = await withTransaction(deps.pool, async conn => {
    const found = await findOfType(conn, id, 'withdrawal');
    if (found.status !== 'pending') throw notPending();
    if (!(await walletRepo.rejectWithdrawal(conn, id, adminId, reason))) throw notPending();
    await audit(conn, adminId, 'reject_withdrawal', 'wallet_transaction', id, reason, now);
    return found;
  });
  return { result: { transactionId: id, status: 'rejected' }, notifications: [{ to: 'user', userId: row.user_id, type: 'WITHDRAWAL_REJECTED', params: { reason } }] };
}

// The CliQ transfer failed (UC-17 5a): only a log entry. The withdrawal stays pending and the money stays held while Finance retries.
async function withdrawalTransferFailed(deps, adminId, id, reason, now) {
  await withTransaction(deps.pool, async conn => {
    const found = await findOfType(conn, id, 'withdrawal');
    if (found.status !== 'pending') throw notPending();
    await audit(conn, adminId, 'withdrawal_transfer_failed', 'wallet_transaction', id, reason, now);
  });
  return { result: { transactionId: id, status: 'pending' }, notifications: [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ledger search, reversals, and the payout of a banned user
// ---------------------------------------------------------------------------------------------------------------------

async function searchTransactions(deps, filters) {
  return (await walletRepo.search(deps.pool, filters)).map(t => ({
    id: t.id, user: { id: t.user_id, fullName: t.full_name, phone: t.phone }, type: t.type, amount: fromCents(toCents(t.amount)), status: t.status,
    rideId: t.ride_id, bookingId: t.booking_id, cliqReference: t.cliq_reference, reversesId: t.reverses_id, processedBy: t.processed_by, note: t.note, createdAt: iso(t.created_at),
  }));
}

// A correction is a NEW row with the opposite amount; the original stays (FR03). Only a completed row that is not itself a reversal, once.
// Pending top-ups and withdrawals are decided through their queues instead.
async function reverse(deps, adminId, id, reason, now) {
  try {
    const reversalId = await withTransaction(deps.pool, async conn => {
      const rid = await walletRepo.reverse(conn, { txId: id, adminId, note: reason, now });
      await audit(conn, adminId, 'reverse_transaction', 'wallet_transaction', id, reason, now);
      return rid;
    });
    return { reversalId };
  } catch (err) {
    if (err && err.name === 'LedgerError') throw new AppError(err.code === 'NOT_FOUND' ? 'NOT_FOUND' : 'NOT_REVERSIBLE', err.message);
    if (err && err.code === 'CONFLICT') throw new AppError('ALREADY_REVERSED', 'This transaction was already reversed.');
    throw err;
  }
}

// The whole balance of a banned user whose wallet is frozen and holds nothing (F9). Recorded as a completed withdrawal.
async function payoutBannedUser(deps, adminId, userId, { payoutName, payoutAlias, reason }, now) {
  return withTransaction(deps.pool, async conn => {
    const [rows] = await conn.query('SELECT status, wallet_balance, held_balance FROM `user` WHERE id = ? FOR UPDATE', [userId]);
    if (!rows.length) throw new AppError('NOT_FOUND', 'User not found.');
    const { status, wallet_balance: balance, held_balance: held } = rows[0];
    const cents = toCents(balance);
    const refuse = () => new AppError('PAYOUT_NOT_ALLOWED', 'Only the balance of a banned user with nothing held can be paid out this way.',
      { status, balance: fromCents(cents), held: fromCents(toCents(held)) });
    if (status !== 'banned' || cents <= 0 || toCents(held) !== 0) throw refuse();
    const id = await walletRepo.adminPayout(conn, { userId, amountCents: cents, payoutName, payoutAlias, adminId, note: reason, now });
    if (id === null) throw refuse();
    await audit(conn, adminId, 'banned_user_payout', 'user', userId, reason, now);
    return { transactionId: id, amount: fromCents(cents) };
  });
}

module.exports = {
  topupQueue, openProof, approveTopup, rejectTopup, withdrawalQueue, completeWithdrawal, rejectWithdrawal, withdrawalTransferFailed,
  searchTransactions, reverse, payoutBannedUser,
};
