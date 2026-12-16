// One-time codes (NFR03, UC-01, UC-02, UC-07, UC-23). 5 digits, valid 5 minutes, single use, 5 wrong attempts then dead.
// Sending limits per phone number, across all purposes: one code per 60 s, 3 per 15 minutes, 5 per rolling 24 hours (F27).
// A used code is expired, not deleted, so it still counts toward the limits (O3); a nightly job deletes rows older than 24 h.
const crypto = require('crypto');
const { AppError } = require('../lib/errors');
const { wholeSeconds } = require('../lib/clock');
const password = require('../lib/password');
const { withTransaction, withNamedLock } = require('../db/tx');
const otpRepo = require('../db/otpRepo');
const { OTP_DIGITS, OTP_MAX_ATTEMPTS, OTP_RESEND_SEC, OTP_MAX_PER_15MIN, OTP_MAX_PER_DAY } = require('../config/rules');

const PURPOSES = ['register', 'password_reset', 'phone_change', 'account_deletion', 'login_unlock'];
const MIN = 60 * 1000, HOUR = 60 * MIN;

function createOtpService({ pool, otpSender }) {
  // Creates and sends a code. `phone` is already normalised (+9627XXXXXXXX). Returns { resendAfterSec }.
  async function request({ phone, purpose, now: rawNow }) {
    if (!PURPOSES.includes(purpose)) throw new RangeError(`purpose must be one of ${PURPOSES.join(', ')}`);
    const now = wholeSeconds(rawNow); // DATETIME rounds fractions: see lib/clock.js
    const code = String(crypto.randomInt(0, 10 ** OTP_DIGITS)).padStart(OTP_DIGITS, '0');
    const codeHash = await password.hash(code);

    // One phone's requests run one after the other (a named lock: there may be no row to lock yet), so parallel requests cannot all pass
    // the limits before any of them has inserted its code.
    await withNamedLock(pool, `ecoride:otp:${phone}`, async conn => {
      const last = await otpRepo.lastCreatedAt(conn, phone);
      if (last) {
        const elapsedSec = (now.getTime() - new Date(last).getTime()) / 1000;
        if (elapsedSec < OTP_RESEND_SEC) {
          throw new AppError('OTP_RESEND_TOO_SOON', `Wait ${Math.ceil(OTP_RESEND_SEC - elapsedSec)} seconds before asking for another code.`,
            { retryAfterSec: Math.ceil(OTP_RESEND_SEC - elapsedSec) });
        }
      }
      if (await otpRepo.countSince(conn, phone, new Date(now.getTime() - 15 * MIN)) >= OTP_MAX_PER_15MIN) {
        throw new AppError('OTP_LIMIT_15MIN', 'Too many codes requested. Try again in a few minutes.');
      }
      if (await otpRepo.countSince(conn, phone, new Date(now.getTime() - 24 * HOUR)) >= OTP_MAX_PER_DAY) {
        throw new AppError('OTP_LIMIT_DAY', 'Daily limit of codes reached. Try again tomorrow.');
      }
      await otpRepo.insert(conn, { phone, purpose, codeHash, now });
    });

    // Sent only after the row is committed. If sending fails the row stays and still counts toward the limits.
    try {
      await otpSender.send({ phone, code, purpose });
    } catch (_err) {
      throw new AppError('OTP_SEND_FAILED', 'The code could not be sent. Try again.');
    }
    return { resendAfterSec: OTP_RESEND_SEC };
  }

  // Checks a code. Returns true; throws OTP_INVALID_OR_EXPIRED or OTP_TOO_MANY_ATTEMPTS. A wrong attempt is committed
  // (the error is thrown after the transaction) so attempts really count. The caller does its own work afterwards in a new
  // transaction, which is fine because the code is already used up.
  async function verify({ phone, purpose, code, now: rawNow }) {
    if (!PURPOSES.includes(purpose)) throw new RangeError(`purpose must be one of ${PURPOSES.join(', ')}`);
    const now = wholeSeconds(rawNow);
    const outcome = await withTransaction(pool, async conn => {
      const row = await otpRepo.findActiveForUpdate(conn, phone, purpose, now);
      if (!row) return { ok: false, attemptsLeft: 0, none: true };
      if (await password.verify(String(code), row.code_hash)) {
        await otpRepo.consume(conn, row.id, now);
        return { ok: true };
      }
      await otpRepo.incrementAttempts(conn, row.id);
      return { ok: false, attemptsLeft: Math.max(OTP_MAX_ATTEMPTS - (row.attempts + 1), 0) };
    });
    if (outcome.ok) return true;
    if (outcome.none) throw new AppError('OTP_INVALID_OR_EXPIRED', 'The code is wrong or has expired.');
    if (outcome.attemptsLeft === 0) throw new AppError('OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new code.');
    throw new AppError('OTP_INVALID_OR_EXPIRED', 'The code is wrong or has expired.', { attemptsLeft: outcome.attemptsLeft });
  }

  return { request, verify };
}

module.exports = { createOtpService, PURPOSES };
