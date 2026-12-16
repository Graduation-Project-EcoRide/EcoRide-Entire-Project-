// Admin sign-in and the admin's own account (FR04, NFR03, F20, F39). Admins are created by a Super Admin, never by self-registration.
const { AppError } = require('../lib/errors');
const password = require('../lib/password');
const { withTransaction } = require('../db/tx');
const adminRepo = require('../db/adminRepo');
const auditRepo = require('../db/auditRepo');

const toAdmin = a => ({ id: a.id, fullName: a.full_name, username: a.username, role: a.role });

async function login(deps, { username, password: plain }) {
  const admin = await adminRepo.findByUsername(deps.pool, username);
  const matches = await password.verify(plain, admin ? admin.password_hash : password.DUMMY_HASH);
  if (!admin || !matches) throw new AppError('INVALID_CREDENTIALS', 'Wrong username or password');
  if (!admin.is_active) throw new AppError('ACCOUNT_DEACTIVATED', 'This admin account is deactivated.');
  const { token, expiresAt } = deps.tokens.signAdminToken(admin);
  return { token, expiresAt, admin: toAdmin(admin) };
}

// Changes the admin's own password. Old tokens stop working; the answer carries a new token.
async function changeOwnPassword(deps, adminId, { currentPassword, newPassword }, now) {
  const admin = await adminRepo.findById(deps.pool, adminId);
  if (!(await password.verify(currentPassword, admin.password_hash))) throw new AppError('INVALID_PASSWORD', 'The current password is wrong.');
  const hash = await password.hash(newPassword);
  return withTransaction(deps.pool, async conn => {
    await adminRepo.updatePassword(conn, adminId, hash);
    await auditRepo.record(conn, { adminId, action: 'change_own_password', targetType: 'admin', targetId: adminId, now });
    const fresh = await adminRepo.findById(conn, adminId);
    return deps.tokens.signAdminToken(fresh);
  });
}

async function logoutAll(deps, adminId, now) {
  await withTransaction(deps.pool, async conn => {
    await adminRepo.bumpTokenVersion(conn, adminId);
    await auditRepo.record(conn, { adminId, action: 'logout_all', targetType: 'admin', targetId: adminId, now });
  });
}

module.exports = { login, changeOwnPassword, logoutAll, toAdmin };
