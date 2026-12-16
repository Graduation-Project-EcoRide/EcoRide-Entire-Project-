// Audit log (FR05). Append-only: triggers refuse UPDATE and DELETE, so this module only inserts and reads.
// Actions are snake_case verbs, e.g. approve_driver_document, ban_user, access_denied, update_setting.
const ACTION = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const MAX_LIMIT = 200;

// `now` is optional; without it the column default (UTC, the session runs in UTC) is used. Returns the new id.
async function record(conn, { adminId, action, targetType, targetId = null, reason = null, now = null }) {
  if (!ACTION.test(action) || action.length > 50) throw new RangeError(`action must be a snake_case verb of at most 50 characters: ${action}`);
  const cols = ['admin_id', 'action', 'target_type', 'target_id', 'reason'];
  const vals = [adminId, action, targetType, targetId, reason];
  if (now) { cols.push('created_at'); vals.push(now); }
  const [r] = await conn.query(`INSERT INTO audit_log (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
  return r.insertId;
}

// Newest first. Filters: adminId, action, targetType, targetId, from (inclusive), to (exclusive), limit (max 200), offset.
async function list(conn, { adminId, action, targetType, targetId, from, to, limit = 50, offset = 0 } = {}) {
  const where = [], params = [];
  const add = (cond, v) => { if (v !== undefined && v !== null) { where.push(cond); params.push(v); } };
  add('admin_id = ?', adminId);
  add('action = ?', action);
  add('target_type = ?', targetType);
  add('target_id = ?', targetId);
  add('created_at >= ?', from);
  add('created_at < ?', to);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), MAX_LIMIT);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT id, admin_id, action, target_type, target_id, reason, created_at FROM audit_log${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, lim, off]);
  return rows;
}

module.exports = { record, list };
