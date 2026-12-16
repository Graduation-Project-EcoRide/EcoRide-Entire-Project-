// Admin accounts (FR05, FR25). Admins are created by a super admin; there is no self-registration.
const { mapErrors } = require('./errors');

const ROLES = ['super_admin', 'support', 'finance', 'verification'];

async function findByUsername(conn, username) {
  const [rows] = await conn.query('SELECT * FROM `admin` WHERE username = ?', [username]);
  return rows[0] || null;
}

async function findById(conn, id) {
  const [rows] = await conn.query('SELECT * FROM `admin` WHERE id = ?', [id]);
  return rows[0] || null;
}

// A username that is already taken gives CONFLICT. Returns the new id.
async function create(conn, { fullName, username, passwordHash, role }) {
  if (!ROLES.includes(role)) throw new RangeError(`role must be one of ${ROLES.join(', ')}`);
  const [r] = await mapErrors(() => conn.query('INSERT INTO `admin` (full_name, username, password_hash, role) VALUES (?, ?, ?, ?)', [fullName, username, passwordHash, role]));
  return r.insertId;
}

// Deactivating also signs the admin out everywhere. Returns affectedRows (0 = already in that state).
async function setActive(conn, id, isActive) {
  const [r] = await conn.query(
    'UPDATE `admin` SET is_active = ?, token_version = token_version + ? WHERE id = ? AND is_active <> ?',
    [isActive ? 1 : 0, isActive ? 0 : 1, id, isActive ? 1 : 0]);
  return r.affectedRows;
}

// A new password also signs the admin out everywhere (token_version + 1). Returns affectedRows.
async function updatePassword(conn, id, passwordHash) {
  const [r] = await conn.query('UPDATE `admin` SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [passwordHash, id]);
  return r.affectedRows;
}

async function bumpTokenVersion(conn, id) {
  const [r] = await conn.query('UPDATE `admin` SET token_version = token_version + 1 WHERE id = ?', [id]);
  return r.affectedRows;
}

// Admin accounts for the Super Admin's list, by id. Never returns the password hash.
async function list(conn, { limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query('SELECT id, full_name, username, role, is_active FROM `admin` ORDER BY id LIMIT ? OFFSET ?', [lim, off]);
  return rows;
}

module.exports = { list, findByUsername, findById, create, setActive, updatePassword, bumpTokenVersion, ROLES };
