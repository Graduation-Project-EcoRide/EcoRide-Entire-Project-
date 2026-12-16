const { route } = require('../registry');
const { validate, z, id, reason } = require('../../lib/validate');
const { pageQuery } = require('../../lib/pagination');
const { requireAdmin } = require('../../middleware/auth');
const c = require('../../controllers/admin/moderation.controller');

const support = requireAdmin('support');
const bool = z.enum(['true', 'false']).transform(v => v === 'true');

const schemas = {
  id: z.object({ id }).strict(),
  list: z.object({
    ...pageQuery,
    q: z.string().trim().min(1).max(100).optional(),
    status: z.enum(['inactive', 'active', 'suspended', 'banned', 'deleted']).optional(),
    isDriver: bool.optional(),
  }).strict(),
  reason: z.object({ reason }).strict(),
};

function register(router) {
  route(router, 'get', '/admin/users', support, validate({ query: schemas.list }), c.users);
  route(router, 'get', '/admin/users/:id', support, validate({ params: schemas.id }), c.getUser);
  route(router, 'post', '/admin/users/:id/suspend', support, validate({ params: schemas.id, body: schemas.reason }), c.suspend);
  route(router, 'post', '/admin/users/:id/reinstate', support, validate({ params: schemas.id, body: schemas.reason }), c.reinstate);
  route(router, 'post', '/admin/users/:id/ban', support, validate({ params: schemas.id, body: schemas.reason }), c.ban);
  route(router, 'get', '/admin/rides/:id', support, validate({ params: schemas.id }), c.getRide);
  route(router, 'post', '/admin/rides/:id/force-cancel', support, validate({ params: schemas.id, body: schemas.reason }), c.forceCancel);
}

module.exports = { register };
