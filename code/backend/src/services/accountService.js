// Changing the phone number (FR25, UC-07 4a) and deleting the account (FR25, UC-23). Both need the password and a code over WhatsApp.
const { AppError } = require('../lib/errors');
const password = require('../lib/password');
const { withTransaction } = require('../db/tx');
const userRepo = require('../db/userRepo');
const driverRepo = require('../db/driverRepo');
const bookingRepo = require('../db/bookingRepo');
const rideRepo = require('../db/rideRepo');
const { toCents } = require('../db/money');
const { loadMe } = require('./authService');

const wrongPassword = () => new AppError('INVALID_PASSWORD', 'The password is wrong.');
const phoneTaken = () => new AppError('PHONE_ALREADY_REGISTERED', 'This phone number is already registered.');

// ---------------------------------------------------------------------------------------------------------------------
// Phone change: password -> a code to the NEW number -> the number changes and every older session ends
// ---------------------------------------------------------------------------------------------------------------------

async function requestPhoneChange(deps, user, { newPhone, password: plain }, now) {
  if (!(await password.verify(plain, user.password_hash))) throw wrongPassword();
  if (newPhone === user.phone) throw new AppError('SAME_PHONE', 'This is already your phone number.');
  if (await userRepo.findByPhone(deps.pool, newPhone)) throw phoneTaken(); // any account, verified or not
  return deps.otpService.request({ phone: newPhone, purpose: 'phone_change', now });
}

// Returns { session, disconnect } where session is a new token for the new phone (the old tokens are dead).
async function confirmPhoneChange(deps, user, { newPhone, code }, now) {
  await deps.otpService.verify({ phone: newPhone, purpose: 'phone_change', code, now });
  try {
    await withTransaction(deps.pool, async conn => {
      await conn.query('SELECT id FROM `user` WHERE id = ? FOR UPDATE', [user.id]);
      await userRepo.changePhone(conn, user.id, newPhone); // also bumps token_version
    });
  } catch (err) {
    if (err.code === 'CONFLICT') throw phoneTaken(); // someone registered it in the meantime
    throw err;
  }
  const fresh = await userRepo.findById(deps.pool, user.id);
  const { token, expiresAt } = deps.tokens.signUserToken(fresh);
  return { token, expiresAt, user: await loadMe(deps.pool, fresh) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Password change while signed in (F51): the current password, then the new one. Every older token ends (token_version + 1) and the
// answer carries a new token for this device; the controller closes the old sockets. The device token stays: it is this device.
// ---------------------------------------------------------------------------------------------------------------------

async function changePassword(deps, user, { currentPassword, newPassword }) {
  if (!(await password.verify(currentPassword, user.password_hash))) throw new AppError('INVALID_PASSWORD', 'The current password is wrong.');
  const passwordHash = await password.hash(newPassword);
  await withTransaction(deps.pool, conn => userRepo.updatePassword(conn, user.id, passwordHash));
  const { token, expiresAt } = deps.tokens.signUserToken(await userRepo.findById(deps.pool, user.id));
  return { token, expiresAt };
}

// ---------------------------------------------------------------------------------------------------------------------
// Account deletion
// ---------------------------------------------------------------------------------------------------------------------

// Locks the user and checks everything that blocks deletion, in this order: live bookings or active rides, a negative balance,
// money in the wallet or on hold. Returns the locked row. Used before AND after the code is checked.
async function lockAndCheckDeletable(conn, userId) {
  const [[row]] = await conn.query('SELECT * FROM `user` WHERE id = ? FOR UPDATE', [userId]);
  const [bookingIds, rideIds] = await Promise.all([bookingRepo.liveIdsForPassenger(conn, userId), rideRepo.activeIdsForDriver(conn, userId)]);
  if (bookingIds.length || rideIds.length) {
    throw new AppError('ACCOUNT_HAS_ACTIVE_ITEMS', 'Finish or cancel your active bookings and rides first.', { bookingIds, rideIds });
  }
  const balance = toCents(row.wallet_balance), held = toCents(row.held_balance);
  if (balance < 0) throw new AppError('NEGATIVE_BALANCE', 'Top up your wallet to clear your negative balance first.');
  if (balance > 0 || held > 0) throw new AppError('WALLET_NOT_EMPTY', 'Withdraw your wallet balance first.');
  return row;
}

async function requestDeletionCode(deps, user, { password: plain }, now) {
  if (!(await password.verify(plain, user.password_hash))) throw wrongPassword();
  return deps.otpService.request({ phone: user.phone, purpose: 'account_deletion', now });
}

// Deletes the account. The checks run BEFORE the code is verified, so a blocked deletion does not use the code up.
// Personal data goes (name, phone, photo); ride, rating and financial records stay, anonymised. The phone becomes free to register again.
async function deleteAccount(deps, user, { code }, now) {
  await withTransaction(deps.pool, conn => lockAndCheckDeletable(conn, user.id));
  await deps.otpService.verify({ phone: user.phone, purpose: 'account_deletion', code, now });
  const photoPath = await withTransaction(deps.pool, async conn => {
    const row = await lockAndCheckDeletable(conn, user.id); // again: things may have changed
    if ((await userRepo.anonymize(conn, user.id)) !== 1) throw new AppError('WALLET_NOT_EMPTY', 'Withdraw your wallet balance first.');
    if (await driverRepo.findByUserId(conn, user.id)) await driverRepo.releasePlate(conn, user.id); // F12
    return row.photo_path;
  });
  if (photoPath) await deps.files.remove(photoPath);
}

module.exports = { changePassword, requestPhoneChange, confirmPhoneChange, requestDeletionCode, deleteAccount };
