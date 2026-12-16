// Registration, login, lockout, password reset and logout for passengers and drivers (FR06, NFR03, UC-01, UC-02, F28, F29).
const { AppError } = require('../lib/errors');
const password = require('../lib/password');
const { withTransaction } = require('../db/tx');
const userRepo = require('../db/userRepo');
const driverRepo = require('../db/driverRepo');
const ratingRepo = require('../db/ratingRepo');
const { toMe } = require('../serializers/user');
const { LOGIN_MAX_FAILS, OTP_RESEND_SEC } = require('../config/rules');

const OTP_BAD = () => new AppError('OTP_INVALID_OR_EXPIRED', 'The code is wrong or has expired.');

async function loadMe(conn, row) {
  const [driverProfile, rating] = await Promise.all([driverRepo.findByUserId(conn, row.id), ratingRepo.ratingSummary(conn, row.id)]);
  return toMe(row, { driverProfile, rating });
}

async function session(deps, row) {
  const { token, expiresAt } = deps.tokens.signUserToken(row);
  return { token, expiresAt, user: await loadMe(deps.pool, row) };
}

async function register(deps, { fullName, phone, password: plain }, now) {
  const existing = await userRepo.findByPhone(deps.pool, phone);
  if (existing && existing.status !== 'inactive') throw new AppError('PHONE_ALREADY_REGISTERED', 'This phone number is already registered. Log in instead.');
  const passwordHash = await password.hash(plain);
  try {
    await withTransaction(deps.pool, conn => userRepo.createInactive(conn, { fullName, phone, passwordHash }));
  } catch (err) {
    if (err.code === 'CONFLICT') throw new AppError('PHONE_ALREADY_REGISTERED', 'This phone number is already registered. Log in instead.');
    throw err;
  }
  const { resendAfterSec } = await deps.otpService.request({ phone, purpose: 'register', now });
  return { phone, otpSent: true, resendAfterSec };
}

async function verifyRegistration(deps, { phone, code }, now) {
  const user = await userRepo.findByPhone(deps.pool, phone);
  if (!user || user.status !== 'inactive') throw OTP_BAD(); // the same answer as a wrong code
  await deps.otpService.verify({ phone, purpose: 'register', code, now });
  await withTransaction(deps.pool, conn => userRepo.activate(conn, user.id));
  return session(deps, await userRepo.findById(deps.pool, user.id));
}

// purpose 'register' needs an unverified account. 'password_reset' and 'login_unlock' send a code only when an active account has this
// phone, and answer the same either way, so nobody can find out which numbers are registered (F29).
async function resendOtp(deps, { phone, purpose }, now) {
  const user = await userRepo.findByPhone(deps.pool, phone);
  if (purpose === 'register') {
    if (!user || user.status !== 'inactive') throw new AppError('NOTHING_TO_VERIFY', 'There is no pending registration for this number.');
  } else if (!user || user.status !== 'active') {
    return { resendAfterSec: OTP_RESEND_SEC };
  }
  return deps.otpService.request({ phone, purpose, now });
}

async function login(deps, { phone, password: plain }) {
  const user = await userRepo.findByPhone(deps.pool, phone);
  if (!user || user.status === 'deleted') {
    await password.verify(plain, password.DUMMY_HASH); // same time as a wrong password
    throw new AppError('INVALID_CREDENTIALS', 'Wrong phone number or password.');
  }
  if (user.failed_logins >= LOGIN_MAX_FAILS) {
    throw new AppError('LOGIN_LOCKED', 'Too many failed attempts. Verify a code sent to your phone first.', { otpRequired: true });
  }
  if (!(await password.verify(plain, user.password_hash))) {
    const failed = await userRepo.incrementFailedLogins(deps.pool, user.id);
    if (failed >= LOGIN_MAX_FAILS) throw new AppError('LOGIN_LOCKED', 'Too many failed attempts. Verify a code sent to your phone first.', { otpRequired: true });
    throw new AppError('INVALID_CREDENTIALS', 'Wrong phone number or password.', { attemptsLeft: LOGIN_MAX_FAILS - failed });
  }
  if (user.status === 'inactive') throw new AppError('ACCOUNT_NOT_VERIFIED', 'Verify your phone number first.');
  if (user.status === 'suspended') throw new AppError('ACCOUNT_SUSPENDED', 'This account is suspended.');
  if (user.status === 'banned') throw new AppError('ACCOUNT_BANNED', 'This account has been banned.');
  await userRepo.resetFailedLogins(deps.pool, user.id);
  return session(deps, user);
}

// After 5 failed logins: the code sent with /auth/otp/resend (purpose login_unlock) clears the counter.
async function unlockLogin(deps, { phone, code }, now) {
  await deps.otpService.verify({ phone, purpose: 'login_unlock', code, now });
  const user = await userRepo.findByPhone(deps.pool, phone);
  if (user) await userRepo.resetFailedLogins(deps.pool, user.id);
}

async function forgotPassword(deps, { phone }, now) {
  return resendOtp(deps, { phone, purpose: 'password_reset' }, now);
}

async function resetPassword(deps, { phone, code, newPassword }, now) {
  const user = await userRepo.findByPhone(deps.pool, phone);
  if (!user || user.status !== 'active') throw OTP_BAD();
  await deps.otpService.verify({ phone, purpose: 'password_reset', code, now });
  const passwordHash = await password.hash(newPassword);
  // A reset is how someone takes back an account another person may be using: every older token ends, the old device stops getting
  // pushes (the app registers its token again after the next login), and the controller closes the old sockets.
  await withTransaction(deps.pool, async conn => {
    await userRepo.updatePassword(conn, user.id, passwordHash); // also ends every older token
    await userRepo.resetFailedLogins(conn, user.id);
    await userRepo.setDeviceToken(conn, user.id, null);
  });
  return { userId: user.id };
}

const logout = (deps, userId) => userRepo.setDeviceToken(deps.pool, userId, null);

// Every token of this user stops working. (Live sockets are disconnected from phase B6.)
async function logoutAll(deps, userId) {
  await withTransaction(deps.pool, async conn => {
    await userRepo.bumpTokenVersion(conn, userId);
    await userRepo.setDeviceToken(conn, userId, null);
  });
}

module.exports = { register, verifyRegistration, resendOtp, login, unlockLogin, forgotPassword, resetPassword, logout, logoutAll, loadMe };
