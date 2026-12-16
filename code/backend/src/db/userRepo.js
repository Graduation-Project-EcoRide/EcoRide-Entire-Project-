// User data access (FR04, FR06, NFR03, UC-01/02/07/23). Every function takes the connection first.
// `token_version` goes up whenever a logged-in session must stop working (password or phone change, ban, suspension, deletion).
const { normalizeJordanMobile } = require('../lib/phone');
const { mapErrors } = require('./errors');

const SETTABLE_STATUSES = ['inactive', 'active', 'suspended', 'banned']; // 'deleted' only through anonymize()
const MODES = ['passenger', 'driver'];

async function findByPhone(conn, phone) {
  const [rows] = await conn.query('SELECT * FROM `user` WHERE phone = ?', [phone]);
  return rows[0] || null;
}

async function findById(conn, id) {
  const [rows] = await conn.query('SELECT * FROM `user` WHERE id = ?', [id]);
  return rows[0] || null;
}

// Registration (UC-01): a phone that registered but never verified is reused. A phone owned by anyone else gives CONFLICT.
// Returns { id, created }.
async function createInactive(conn, { fullName, phone, passwordHash }) {
  const [existing] = await conn.query("SELECT id FROM `user` WHERE phone = ? AND status = 'inactive' FOR UPDATE", [phone]);
  if (existing.length) {
    await conn.query('UPDATE `user` SET full_name = ?, password_hash = ?, failed_logins = 0 WHERE id = ?', [fullName, passwordHash, existing[0].id]);
    return { id: existing[0].id, created: false };
  }
  const [r] = await mapErrors(() => conn.query("INSERT INTO `user` (full_name, phone, password_hash, status) VALUES (?, ?, ?, 'inactive')", [fullName, phone, passwordHash]));
  return { id: r.insertId, created: true };
}

// inactive -> active after the OTP is verified. Returns affectedRows.
async function activate(conn, id) {
  const [r] = await conn.query("UPDATE `user` SET status = 'active' WHERE id = ? AND status = 'inactive'", [id]);
  return r.affectedRows;
}

// Returns the new count.
async function incrementFailedLogins(conn, id) {
  await conn.query('UPDATE `user` SET failed_logins = LEAST(failed_logins + 1, 255) WHERE id = ?', [id]);
  const [rows] = await conn.query('SELECT failed_logins FROM `user` WHERE id = ?', [id]);
  return rows.length ? rows[0].failed_logins : null;
}

async function resetFailedLogins(conn, id) {
  const [r] = await conn.query('UPDATE `user` SET failed_logins = 0 WHERE id = ? AND failed_logins <> 0', [id]);
  return r.affectedRows;
}

// Only the fields that are passed change. photoPath: null clears the photo.
async function updateProfile(conn, id, { fullName, photoPath } = {}) {
  const sets = [], params = [];
  if (fullName !== undefined) { sets.push('full_name = ?'); params.push(fullName); }
  if (photoPath !== undefined) { sets.push('photo_path = ?'); params.push(photoPath); }
  if (!sets.length) return 0;
  const [r] = await mapErrors(() => conn.query(`UPDATE \`user\` SET ${sets.join(', ')} WHERE id = ? AND status <> 'deleted'`, [...params, id]));
  return r.affectedRows;
}

async function setDeviceToken(conn, id, token) {
  const [r] = await conn.query("UPDATE `user` SET device_token = ? WHERE id = ? AND status <> 'deleted'", [token, id]);
  return r.affectedRows;
}

// Clears the device token only if it is still the given one (FCM said it is invalid; the user may have registered a new one meanwhile).
async function clearDeviceTokenIf(conn, id, token) {
  const [r] = await conn.query('UPDATE `user` SET device_token = NULL WHERE id = ? AND device_token = ?', [id, token]);
  return r.affectedRows;
}

async function setLastMode(conn, id, mode) {
  if (!MODES.includes(mode)) throw new RangeError(`mode must be one of ${MODES.join(', ')}`);
  const [r] = await conn.query("UPDATE `user` SET last_mode = ? WHERE id = ? AND status <> 'deleted'", [mode, id]);
  return r.affectedRows;
}

// Logout from all devices.
async function bumpTokenVersion(conn, id) {
  const [r] = await conn.query('UPDATE `user` SET token_version = token_version + 1 WHERE id = ?', [id]);
  return r.affectedRows;
}

async function updatePassword(conn, id, passwordHash) {
  const [r] = await conn.query("UPDATE `user` SET password_hash = ?, token_version = token_version + 1 WHERE id = ? AND status <> 'deleted'", [passwordHash, id]);
  return r.affectedRows;
}

// A phone that already belongs to someone else gives CONFLICT (uq_user_phone).
async function changePhone(conn, id, newPhone) {
  const [r] = await mapErrors(() => conn.query("UPDATE `user` SET phone = ?, token_version = token_version + 1 WHERE id = ? AND status <> 'deleted'", [newPhone, id]));
  return r.affectedRows;
}

// Suspending or banning also signs the user out everywhere.
async function setStatus(conn, id, status) {
  if (status === 'deleted') throw new RangeError("use anonymize() to delete an account");
  if (!SETTABLE_STATUSES.includes(status)) throw new RangeError(`status must be one of ${SETTABLE_STATUSES.join(', ')}`);
  const bump = status === 'suspended' || status === 'banned' ? ', token_version = token_version + 1' : '';
  const [r] = await conn.query(`UPDATE \`user\` SET status = ?${bump} WHERE id = ? AND status <> 'deleted'`, [status, id]);
  return r.affectedRows;
}

// Account deletion (UC-23): the row stays, the personal data goes, the phone becomes free.
// Works only with a zero wallet and nothing held. The service first checks there are no live bookings or active rides.
// Returns affectedRows (0 = not allowed).
async function anonymize(conn, id) {
  const [r] = await conn.query(
    `UPDATE \`user\` SET full_name = NULL, phone = NULL, photo_path = NULL, device_token = NULL, status = 'deleted', token_version = token_version + 1
     WHERE id = ? AND wallet_balance = 0 AND held_balance = 0 AND status <> 'deleted'`, [id]);
  return r.affectedRows;
}

// Active users who have a device token, in id order, for a broadcast. Pass the last id of the previous batch as afterId.
// Support's user search (UC-16): `q` is part of the name, a phone number (any accepted format) or an id. Deleted users are left out unless
// status is 'deleted'. isDriver true: has a driver profile (any state); false: has none. Newest id last.
async function search(conn, { q, status, isDriver, limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 101);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const where = [status ? 'u.status = ?' : "u.status <> 'deleted'"], params = status ? [status] : [];
  if (q !== undefined && q !== '') {
    const phone = normalizeJordanMobile(q);
    const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
    const parts = ['u.full_name LIKE ?'], vals = [like];
    if (phone) { parts.push('u.phone = ?'); vals.push(phone); }
    if (/^\d{1,10}$/.test(q)) { parts.push('u.id = ?'); vals.push(Number(q)); }
    where.push('(' + parts.join(' OR ') + ')');
    params.push(...vals);
  }
  if (isDriver === true) where.push('dp.user_id IS NOT NULL');
  if (isDriver === false) where.push('dp.user_id IS NULL');
  const [rows] = await conn.query(
    `SELECT u.id, u.full_name, u.phone, u.status, u.wallet_balance, u.held_balance, u.created_at, dp.driver_status
     FROM \`user\` u LEFT JOIN driver_profile dp ON dp.user_id = u.id WHERE ${where.join(' AND ')} ORDER BY u.id LIMIT ? OFFSET ?`, [...params, lim, off]);
  return rows;
}

async function listPushTargets(conn, { afterId = 0, limit = 500 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 500, 1), 1000);
  const [rows] = await conn.query("SELECT id, device_token FROM `user` WHERE status = 'active' AND device_token IS NOT NULL AND id > ? ORDER BY id LIMIT ?", [afterId, lim]);
  return rows;
}

module.exports = {
  listPushTargets,
  search, findByPhone, findById, createInactive, activate, incrementFailedLogins, resetFailedLogins, updateProfile,
  setDeviceToken, clearDeviceTokenIf, setLastMode, bumpTokenVersion, updatePassword, changePhone, setStatus, anonymize,
};
