// One-time passwords (NFR03). The table has no foreign key because codes are used before a user exists.
// A used code is expired (expires_at = now), not deleted, so the resend limits still count it (O3).
// A nightly job deletes rows older than 24 h (Phase 12). Code hashes are bcrypt, compared in the service.
const { OTP_TTL_MIN, OTP_MAX_ATTEMPTS } = require('../config/rules');

// Rows created at or after `since`, for the "3 per 15 minutes" and "5 per day" limits.
async function countSince(conn, phone, since) {
  const [rows] = await conn.query('SELECT COUNT(*) AS n FROM otp_code WHERE phone = ? AND created_at >= ?', [phone, since]);
  return Number(rows[0].n);
}

// For the 60-second resend wait. Null when the phone has no code.
async function lastCreatedAt(conn, phone) {
  const [rows] = await conn.query('SELECT MAX(created_at) AS t FROM otp_code WHERE phone = ?', [phone]);
  return rows[0].t || null;
}

async function insert(conn, { phone, purpose, codeHash, now }) {
  const expiresAt = new Date(now.getTime() + OTP_TTL_MIN * 60 * 1000);
  const [r] = await conn.query('INSERT INTO otp_code (phone, purpose, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', [phone, purpose, codeHash, expiresAt, now]);
  return r.insertId;
}

// The newest code that has not expired and still has attempts left, or null.
async function findActive(conn, phone, purpose, now) {
  const [rows] = await conn.query(
    'SELECT * FROM otp_code WHERE phone = ? AND purpose = ? AND expires_at > ? AND attempts < ? ORDER BY created_at DESC, id DESC LIMIT 1',
    [phone, purpose, now, OTP_MAX_ATTEMPTS]);
  return rows[0] || null;
}

// Same as findActive, but locks the row, so two verifications of one code cannot both count their attempt.
async function findActiveForUpdate(conn, phone, purpose, now) {
  const [rows] = await conn.query(
    'SELECT * FROM otp_code WHERE phone = ? AND purpose = ? AND expires_at > ? AND attempts < ? ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE',
    [phone, purpose, now, OTP_MAX_ATTEMPTS]);
  return rows[0] || null;
}

// Returns affectedRows (0 once the limit is reached).
async function incrementAttempts(conn, id) {
  const [r] = await conn.query('UPDATE otp_code SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [id, OTP_MAX_ATTEMPTS]);
  return r.affectedRows;
}

// Mark a code as used by expiring it now. Never extends a code that has already expired.
async function consume(conn, id, now) {
  const [r] = await conn.query('UPDATE otp_code SET expires_at = LEAST(expires_at, ?) WHERE id = ?', [now, id]);
  return r.affectedRows;
}

// Returns the number of rows deleted.
async function purgeOlderThan(conn, cutoff) {
  const [r] = await conn.query('DELETE FROM otp_code WHERE created_at < ?', [cutoff]);
  return r.affectedRows;
}

module.exports = { countSince, lastCreatedAt, insert, findActive, findActiveForUpdate, incrementAttempts, consume, purgeOlderThan };
