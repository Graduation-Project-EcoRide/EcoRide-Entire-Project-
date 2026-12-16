const { route } = require('../registry');
const { validate, z, password } = require('../../lib/validate');
const { requireAdmin } = require('../../middleware/auth');
const c = require('../../controllers/admin/auth.controller');

const loginBody = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(72) }).strict();
const passwordBody = z.object({ currentPassword: z.string().min(1).max(72), newPassword: password }).strict();

function register(router, deps) {
  route(router, 'post', '/admin/auth/login', deps.limiters.login, validate({ body: loginBody }), c.login);
  route(router, 'get', '/admin/me', requireAdmin(), c.me);
  route(router, 'post', '/admin/me/password', requireAdmin(), validate({ body: passwordBody }), c.changePassword);
  route(router, 'post', '/admin/auth/logout-all', requireAdmin(), c.logoutAll);
}

module.exports = { register };
