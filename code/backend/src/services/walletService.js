// The user's wallet: balance view, ledger, CliQ top-up requests and withdrawal requests (FR03, FR09, UC-21, NFR07, O14).
// Finance decides top-ups and withdrawals in phase B12; here the user only asks.
const { AppError } = require('../lib/errors');
const { wholeSeconds } = require('../lib/clock');
const { fromCents, toCents } = require('../db/money');
const { withTransaction } = require('../db/tx');
const userRepo = require('../db/userRepo');
const driverRepo = require('../db/driverRepo');
const settingRepo = require('../db/settingRepo');
const walletRepo = require('../db/walletRepo');
const EVENTS = require('../sockets/events');
const { toTransaction } = require('../serializers/wallet');

const D = walletRepo.DEPOSIT_CENTS;

// What a user may withdraw (UC-21): an approved driver the whole available balance (wallet - held); anyone else the available balance
// minus the 1.00 deposit. Never below 0, so 0 for a negative balance.
function withdrawableCents(balanceCents, heldCents, isApprovedDriver) {
  const available = balanceCents - heldCents;
  if (balanceCents < 0) return 0;
  return Math.max(isApprovedDriver ? available : available - D, 0);
}

async function isApprovedDriver(conn, userId) {
  const profile = await driverRepo.findByUserId(conn, userId);
  return Boolean(profile && profile.driver_status === 'approved');
}

async function summary(deps, userId) {
  const [user, approved, minBalance] = await Promise.all([
    userRepo.findById(deps.pool, userId), isApprovedDriver(deps.pool, userId), settingRepo.get(deps.pool, 'driver_min_balance')]);
  const balance = toCents(user.wallet_balance), held = toCents(user.held_balance), available = balance - held;
  return {
    balance: fromCents(balance),
    held: fromCents(held),
    available: fromCents(available),
    withdrawable: fromCents(withdrawableCents(balance, held, approved)),
    driverMinBalance: fromCents(toCents(minBalance)),
    isApprovedDriver: approved,
    canOfferRides: approved && available >= toCents(minBalance),
    canRequestRides: balance >= 0 && available >= D,
  };
}

async function transactions(deps, userId, { limit, offset }) {
  return (await walletRepo.listForUser(deps.pool, userId, { limit, offset })).map(toTransaction);
}

// A pending top-up with the proof of the CliQ transfer. A reference that is pending or approved gives 409 CLIQ_REFERENCE_USED; a rejected
// reference may be sent again (O14). The proof file is removed again if the top-up is not saved.
async function requestTopup(deps, userId, { amountCents, cliqReference, transferAt }, proof, now) {
  const at = wholeSeconds(transferAt); // DATETIME has whole seconds (see lib/clock.js)
  if (at.getTime() > now.getTime()) throw new AppError('TRANSFER_TIME_IN_FUTURE', 'The transfer time cannot be in the future.');
  const proofPath = await deps.files.save({ kind: 'proofs', userId, buffer: proof.buffer, ext: proof.ext });
  try {
    const row = await withTransaction(deps.pool, async conn => {
      const id = await walletRepo.submitTopup(conn, { userId, amountCents, cliqReference, cliqTransferAt: at, proofPath, now });
      return walletRepo.findById(conn, id);
    });
    return { transaction: toTransaction(row), notifications: [{ to: 'admins', roles: ['finance'], event: EVENTS.ADMIN_TOPUP, payload: { transactionId: row.id, userId, amount: fromCents(amountCents) } }] };
  } catch (err) {
    await deps.files.remove(proofPath);
    if (err && err.code === 'CONFLICT') throw new AppError('CLIQ_REFERENCE_USED', 'This CliQ reference number was already used.');
    throw err;
  }
}

// A pending withdrawal: the amount is held until Finance sends the CliQ transfer. The user row is locked, so two requests of one user
// run one after the other and can never hold more than the balance allows (NFR07).
// Answers `warning: 'BELOW_DRIVER_MINIMUM'` when an approved driver's remaining available balance falls under the driver minimum (UC-21 step 8).
async function requestWithdrawal(deps, userId, { amountCents, payoutName, payoutAlias }, now) {
  const minBalance = toCents(await settingRepo.get(deps.pool, 'driver_min_balance'));
  const out = await withTransaction(deps.pool, async conn => {
    const [[user]] = await conn.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ? FOR UPDATE', [userId]);
    const approved = await isApprovedDriver(conn, userId);
    const balance = toCents(user.wallet_balance), held = toCents(user.held_balance), available = balance - held;
    const withdrawable = withdrawableCents(balance, held, approved);
    if (balance < 0) throw new AppError('NEGATIVE_BALANCE', 'Top up your wallet to clear your negative balance first.');
    if (amountCents > available) throw new AppError('AMOUNT_EXCEEDS_WITHDRAWABLE', 'The amount is more than your available balance.', { withdrawable: fromCents(withdrawable) });
    // F52: a withdrawal that empties the whole available balance is allowed for anybody (closing the wallet, so the account can be deleted: UC-23 needs an empty wallet).
    // A partial withdrawal still has to leave the 1.00 deposit (UC-21). Money held for bookings is never part of `available`.
    const emptiesWallet = amountCents === available;
    if (amountCents > withdrawable && !emptiesWallet) throw new AppError('MIN_BALANCE_MUST_REMAIN', 'A minimum balance of 1 JOD must remain in your wallet. To take everything out, withdraw the whole available balance.', { withdrawable: fromCents(withdrawable), available: fromCents(available) });
    const id = await walletRepo.requestWithdrawal(conn, { userId, amountCents, payoutName, payoutAlias, isApprovedDriver: approved || emptiesWallet, now });
    if (id === null) throw new AppError('AMOUNT_EXCEEDS_WITHDRAWABLE', 'The amount is more than you can withdraw.', { withdrawable: fromCents(withdrawable) });
    return { row: await walletRepo.findById(conn, id), warning: approved && available - amountCents < minBalance ? 'BELOW_DRIVER_MINIMUM' : null };
  });
  return {
    transaction: { ...toTransaction(out.row), warning: out.warning },
    notifications: [{ to: 'admins', roles: ['finance'], event: EVENTS.ADMIN_WITHDRAWAL, payload: { transactionId: out.row.id, userId, amount: fromCents(amountCents) } }],
  };
}

module.exports = { summary, transactions, requestTopup, requestWithdrawal, withdrawableCents };
