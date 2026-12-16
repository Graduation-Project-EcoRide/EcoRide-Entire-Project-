const service = require('../../services/adminAuthService');
const { ok, noContent } = require('../../lib/respond');
const { iso } = require('../../lib/serialize');

async function login(req, res) {
  const r = await service.login(req.deps, req.valid.body);
  return ok(res, { token: r.token, expiresAt: iso(r.expiresAt), admin: r.admin });
}

const me = async (req, res) => ok(res, service.toAdmin(req.admin));

async function changePassword(req, res) {
  const r = await service.changeOwnPassword(req.deps, req.admin.id, req.valid.body, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', adminId: req.admin.id }]); // the old token is dead, so are the old sockets
  return ok(res, { token: r.token, expiresAt: iso(r.expiresAt) });
}

async function logoutAll(req, res) {
  await service.logoutAll(req.deps, req.admin.id, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', adminId: req.admin.id }]);
  return noContent(res);
}

module.exports = { login, me, changePassword, logoutAll };
