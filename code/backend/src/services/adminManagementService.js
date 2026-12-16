// The Super Admin's account management and audit view (FR04, FR05, F33, F46).
// Roles are strict (F40): only the Super Admin creates and deactivates admins and reads the audit log.
// A deactivated admin is never reactivated (F46): they need a new account.
const { AppError } = require('../lib/errors');
const password = require('../lib/password');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const adminRepo = require('../db/adminRepo');
const auditRepo = require('../db/auditRepo');
const auditViewRepo = require('../db/auditViewRepo');

const toAdmin = a => ({ id: a.id, fullName: a.full_name, username: a.username, role: a.role, isActive: Boolean(a.is_active) });

async function list(deps, { limit, offset }) {
  return (await adminRepo.list(deps.pool, { limit, offset })).map(toAdmin);
}

async function create(deps, adminId, { fullName, username, password: plain, role }, now) {
  const passwordHash = await password.hash(plain);
  try {
    return await withTransaction(deps.pool, async conn => {
      const id = await adminRepo.create(conn, { fullName, username, passwordHash, role });
      await auditRepo.record(conn, { adminId, action: 'create_admin', targetType: 'admin', targetId: id, reason: `${username} (${role})`, now });
      return toAdmin(await adminRepo.findById(conn, id));
    });
  } catch (err) {
    if (err.code === 'CONFLICT') throw new AppError('USERNAME_TAKEN', 'This username is already taken.');
    throw err;
  }
}

// Deactivating also signs the admin out everywhere (token_version + 1); the caller closes their sockets.
async function deactivate(deps, adminId, targetId, reason, now) {
  if (targetId === adminId) throw new AppError('CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account.');
  return withTransaction(deps.pool, async conn => {
    const target = await adminRepo.findById(conn, targetId);
    if (!target) throw new AppError('NOT_FOUND', 'Admin not found.');
    if ((await adminRepo.setActive(conn, targetId, false)) !== 1) throw new AppError('ALREADY_INACTIVE', 'This admin is already deactivated.');
    await auditRepo.record(conn, { adminId, action: 'deactivate_admin', targetType: 'admin', targetId, reason, now });
    return toAdmin(await adminRepo.findById(conn, targetId));
  });
}

async function listAudit(deps, filters) {
  const rows = await auditViewRepo.listWithAdmin(deps.pool, filters);
  return rows.map(r => ({
    id: Number(r.id), adminId: r.admin_id, adminUsername: r.admin_username, action: r.action,
    targetType: r.target_type, targetId: r.target_id, reason: r.reason, createdAt: iso(r.created_at),
  }));
}

module.exports = { list, create, deactivate, listAudit };
