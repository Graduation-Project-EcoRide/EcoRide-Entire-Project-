const { route } = require('./registry');
const { validate, z, phone, password, id } = require('../lib/validate');
const { requireUser, requireUserOrAdmin } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const c = require('../controllers/me.controller');

const code = z.string().regex(/^\d{5}$/, 'The code has 5 digits');
const schemas = {
  name: z.object({ fullName: z.string().trim().min(2).max(100) }).strict(),
  mode: z.object({ mode: z.enum(['passenger', 'driver']) }).strict(),
  deviceToken: z.object({ token: z.string().min(1).max(255) }).strict(),
  phoneOtp: z.object({ newPhone: phone, password: z.string().min(1).max(72) }).strict(),
  phoneConfirm: z.object({ newPhone: phone, code }).strict(),
  deletionOtp: z.object({ password: z.string().min(1).max(72) }).strict(),
  deletion: z.object({ code }).strict(),
  userId: z.object({ id }).strict(),
  password: z.object({ currentPassword: z.string().min(1).max(72), newPassword: password }).strict(),
};

function register(router, deps) {
  const { otp } = deps.limiters;
  route(router, 'get', '/me', requireUser, c.getMe);
  route(router, 'patch', '/me', requireUser, validate({ body: schemas.name }), c.updateMe);
  route(router, 'put', '/me/photo', requireUser, upload.single('photo', ['jpeg', 'png']), c.putPhoto);
  route(router, 'delete', '/me/photo', requireUser, c.deletePhoto);
  route(router, 'patch', '/me/mode', requireUser, validate({ body: schemas.mode }), c.setMode);
  route(router, 'put', '/me/device-token', requireUser, validate({ body: schemas.deviceToken }), c.putDeviceToken);
  route(router, 'delete', '/me/device-token', requireUser, c.deleteDeviceToken);
  // the login limiter: guessing the current password from a stolen session is limited like guessing it at login
  route(router, 'post', '/me/password', requireUser, deps.limiters.login, validate({ body: schemas.password }), c.changePassword);
  route(router, 'post', '/me/phone/otp', requireUser, otp, validate({ body: schemas.phoneOtp }), c.requestPhoneChange);
  route(router, 'post', '/me/phone', requireUser, validate({ body: schemas.phoneConfirm }), c.confirmPhoneChange);
  route(router, 'post', '/me/deletion/otp', requireUser, otp, validate({ body: schemas.deletionOtp }), c.requestDeletionCode);
  route(router, 'delete', '/me', requireUser, validate({ body: schemas.deletion }), c.deleteAccount);

  route(router, 'get', '/users/:id/photo', requireUserOrAdmin, validate({ params: schemas.userId }), c.getPhoto);
  route(router, 'get', '/users/:id/profile', requireUserOrAdmin, validate({ params: schemas.userId }), c.getPublicProfile);
}

module.exports = { register };
