const { route } = require('./registry');
const { validate, z, phone, password } = require('../lib/validate');
const { requireUser } = require('../middleware/auth');
const c = require('../controllers/auth.controller');

const code = z.string().regex(/^\d{5}$/, 'The code has 5 digits');
const schemas = {
  register: z.object({ fullName: z.string().trim().min(2).max(100), phone, password }).strict(),
  verify: z.object({ phone, code }).strict(),
  resend: z.object({ phone, purpose: z.enum(['register', 'password_reset', 'login_unlock']) }).strict(),
  login: z.object({ phone, password: z.string().min(1).max(72) }).strict(),
  forgot: z.object({ phone }).strict(),
  reset: z.object({ phone, code, newPassword: password }).strict(),
};

function register(router, deps) {
  const { otp, login } = deps.limiters;
  route(router, 'post', '/auth/register', otp, validate({ body: schemas.register }), c.register);
  route(router, 'post', '/auth/register/verify', validate({ body: schemas.verify }), c.verifyRegistration);
  route(router, 'post', '/auth/otp/resend', otp, validate({ body: schemas.resend }), c.resendOtp);
  route(router, 'post', '/auth/login', login, validate({ body: schemas.login }), c.login);
  route(router, 'post', '/auth/login/unlock', validate({ body: schemas.verify }), c.unlockLogin);
  route(router, 'post', '/auth/password/forgot', otp, validate({ body: schemas.forgot }), c.forgotPassword);
  route(router, 'post', '/auth/password/reset', validate({ body: schemas.reset }), c.resetPassword);
  route(router, 'post', '/auth/logout', requireUser, c.logout);
  route(router, 'post', '/auth/logout-all', requireUser, c.logoutAll);
}

module.exports = { register };
