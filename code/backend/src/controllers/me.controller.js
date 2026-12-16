const profile = require('../services/profileService');
const account = require('../services/accountService');
const { ok, accepted, noContent } = require('../lib/respond');
const { iso } = require('../lib/serialize');

const getMe = async (req, res) => ok(res, await profile.getMe(req.deps, req.userId));
const updateMe = async (req, res) => ok(res, await profile.updateName(req.deps, req.userId, req.valid.body.fullName));
const putPhoto = async (req, res) => ok(res, await profile.setPhoto(req.deps, req.userId, req.uploads.photo));

async function deletePhoto(req, res) {
  await profile.removePhoto(req.deps, req.userId);
  return noContent(res);
}

// Streams the file; a read error after the headers went out can only end the response.
async function getPhoto(req, res, next) {
  const file = await profile.openPhoto(req.deps, req.valid.params.id);
  res.set({ 'Content-Type': file.contentType, 'Content-Length': String(file.size), 'Cache-Control': 'private, max-age=300' });
  file.stream.on('error', err => (res.headersSent ? res.destroy(err) : next(err)));
  file.stream.pipe(res);
}

const getPublicProfile = async (req, res) => ok(res, await profile.publicProfile(req.deps, req.valid.params.id));
const setMode = async (req, res) => ok(res, await profile.setMode(req.deps, req.userId, req.valid.body.mode));

async function putDeviceToken(req, res) {
  await profile.setDeviceToken(req.deps, req.userId, req.valid.body.token);
  return noContent(res);
}

async function deleteDeviceToken(req, res) {
  await profile.setDeviceToken(req.deps, req.userId, null);
  return noContent(res);
}

async function changePassword(req, res) {
  const r = await account.changePassword(req.deps, req.user, req.valid.body);
  req.deps.notifier.dispatch([{ to: 'disconnect', userId: req.userId }]); // the old sessions' sockets close: their tokens are revoked
  return ok(res, { token: r.token, expiresAt: iso(r.expiresAt) });
}

const requestPhoneChange = async (req, res) => accepted(res, await account.requestPhoneChange(req.deps, req.user, req.valid.body, req.now));

async function confirmPhoneChange(req, res) {
  const r = await account.confirmPhoneChange(req.deps, req.user, req.valid.body, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', userId: req.userId }]); // sockets of the old sessions close
  return ok(res, { token: r.token, expiresAt: iso(r.expiresAt), user: r.user });
}

const requestDeletionCode = async (req, res) => accepted(res, await account.requestDeletionCode(req.deps, req.user, req.valid.body, req.now));

async function deleteAccount(req, res) {
  await account.deleteAccount(req.deps, req.user, req.valid.body, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', userId: req.userId }]);
  return noContent(res);
}

module.exports = {
  getMe, updateMe, putPhoto, deletePhoto, getPhoto, getPublicProfile, setMode, putDeviceToken, deleteDeviceToken,
  changePassword, requestPhoneChange, confirmPhoneChange, requestDeletionCode, deleteAccount,
};
