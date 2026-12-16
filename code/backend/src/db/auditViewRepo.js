// Read-only view of the audit log for the Super Admin (FR05, F33), with the admin's username. It lives apart from auditRepo, which stays
// "insert and read only" by design (a test guards its exports). The log itself is append-only: triggers refuse UPDATE and DELETE.
const MAX_LIMIT = 200;

// Newest first. Filters: adminId, action, targetType, targetId, from (inclusive), to (exclusive), limit (max 200), offset.
async function listWithAdmin(conn, { adminId, action, targetType, targetId, from, to, limit = 50, offset = 0 } = {}) {
  const where = [], params = [];
  const add = (cond, v) => { if (v !== undefined && v !== null) { where.push(cond); params.push(v); } };
  add('a.admin_id = ?', adminId);
  add('a.action = ?', action);
  add('a.target_type = ?', targetType);
  add('a.target_id = ?', targetId);
  add('a.created_at >= ?', from);
  add('a.created_at < ?', to);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), MAX_LIMIT);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT a.id, a.admin_id, ad.username AS admin_username, a.action, a.target_type, a.target_id, a.reason, a.created_at
     FROM audit_log a JOIN \`admin\` ad ON ad.id = a.admin_id${where.length ? ' WHERE ' + where.join(' AND ') : ''}
     ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`, [...params, lim, off]);
  return rows;
}

module.exports = { listWithAdmin };
