// Authentication and roles (backend roadmap Part C5). Every request re-reads the account, so a revoked token_version, a ban,
// a suspension or a deactivation takes effect at once.
//   requireUser, requireDriver({ allowSuspended }), requireAdmin(...roles)
// Roles are strict: there is no superuser (F40). A refused admin request is written to the audit log (FR04).
const { AppError } = require('../lib/errors');
const userRepo = require('../db/userRepo');
const adminRepo = require('../db/adminRepo');
const driverRepo = require('../db/driverRepo');
const auditRepo = require('../db/auditRepo');

function bearer(req) {
  const h = req.get('authorization');
  const m = typeof h === 'string' && h.match(/^Bearer\s+(\S+)$/i);
  if (!m) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return m[1];
}

// Returns the user row for a user token, or throws. Also used by the socket server (B6).
async function authenticateUserToken(deps, token) {
  const payload = deps.tokens.verifyUserToken(token);
  const user = await userRepo.findById(deps.pool, payload.sub);
  if (!user || user.status === 'deleted' || user.token_version !== payload.tv) throw new AppError('UNAUTHENTICATED', 'Sign in again.');
  if (user.status === 'inactive') throw new AppError('ACCOUNT_NOT_VERIFIED', 'Verify your phone number first.');
  if (user.status === 'suspended') throw new AppError('ACCOUNT_SUSPENDED', 'This account is suspended.');
  if (user.status === 'banned') throw new AppError('ACCOUNT_BANNED', 'This account has been banned.');
  return user;
}

async function authenticateAdminToken(deps, token) {
  const payload = deps.tokens.verifyAdminToken(token);
  const admin = await adminRepo.findById(deps.pool, payload.sub);
  if (!admin || admin.token_version !== payload.tv) throw new AppError('UNAUTHENTICATED', 'Sign in again.');
  if (!admin.is_active) throw new AppError('ACCOUNT_DEACTIVATED', 'This admin account is deactivated.');
  return admin;
}

const requireUser = async (req, res, next) => {
  try {
    req.user = await authenticateUserToken(req.deps, bearer(req));
    req.userId = req.user.id;
    next();
  } catch (err) { next(err); }
};

function requireDriver({ allowSuspended = false } = {}) {
  return async (req, res, next) => {
    try {
      await new Promise((resolve, reject) => requireUser(req, res, e => (e ? reject(e) : resolve())));
      const profile = await driverRepo.findByUserId(req.deps.pool, req.userId);
      const ok = profile && (profile.driver_status === 'approved' || (allowSuspended && profile.driver_status === 'suspended'));
      if (!ok) throw new AppError('DRIVER_NOT_APPROVED', 'You are not an approved driver.');
      req.driver = profile;
      next();
    } catch (err) { next(err); }
  };
}

function requireAdmin(...roles) {
  return async (req, res, next) => {
    try {
      const admin = await authenticateAdminToken(req.deps, bearer(req));
      req.admin = admin;
      if (roles.length && !roles.includes(admin.role)) {
        await auditRepo.record(req.deps.pool, {
          adminId: admin.id, action: 'access_denied', targetType: 'endpoint', targetId: null,
          reason: `${req.method} ${req.originalUrl}`.slice(0, 500), now: req.now,
        });
        throw new AppError('FORBIDDEN', 'Your role does not allow this.');
      }
      next();
    } catch (err) { next(err); }
  };
}

// A signed-in user OR admin (for files both may see, like profile photos). Sets req.user or req.admin.
const requireUserOrAdmin = async (req, res, next) => {
  try {
    const token = bearer(req);
    try {
      req.user = await authenticateUserToken(req.deps, token);
      req.userId = req.user.id;
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'UNAUTHENTICATED') throw err; // a real user token that is not allowed: say why
      req.admin = await authenticateAdminToken(req.deps, token);
    }
    next();
  } catch (err) { next(err); }
};

module.exports = { requireUserOrAdmin, requireUser, requireDriver, requireAdmin, authenticateUserToken, authenticateAdminToken };
