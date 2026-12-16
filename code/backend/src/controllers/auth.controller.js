const service = require('../services/authService');
const { ok, created, accepted, noContent } = require('../lib/respond');
const { iso } = require('../lib/serialize');

const sessionBody = s => ({ token: s.token, expiresAt: iso(s.expiresAt), user: s.user });

const register = async (req, res) => accepted(res, await service.register(req.deps, req.valid.body, req.now));
const verifyRegistration = async (req, res) => created(res, sessionBody(await service.verifyRegistration(req.deps, req.valid.body, req.now)));
const resendOtp = async (req, res) => accepted(res, await service.resendOtp(req.deps, req.valid.body, req.now));
const login = async (req, res) => ok(res, sessionBody(await service.login(req.deps, req.valid.body)));

async function unlockLogin(req, res) {
  await service.unlockLogin(req.deps, req.valid.body, req.now);
  return noContent(res);
}

const forgotPassword = async (req, res) => accepted(res, await service.forgotPassword(req.deps, req.valid.body, req.now));

async function resetPassword(req, res) {
  const { userId } = await service.resetPassword(req.deps, req.valid.body, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', userId }]); // the old sessions' sockets close: their tokens are revoked
  return noContent(res);
}

async function logout(req, res) {
  await service.logout(req.deps, req.userId);
  return noContent(res);
}

async function logoutAll(req, res) {
  await service.logoutAll(req.deps, req.userId);
  req.deps.notifier.dispatch([{ to: 'disconnect', userId: req.userId }]); // live sockets close: their tokens are revoked
  return noContent(res);
}

module.exports = { register, verifyRegistration, resendOtp, login, unlockLogin, forgotPassword, resetPassword, logout, logoutAll };
