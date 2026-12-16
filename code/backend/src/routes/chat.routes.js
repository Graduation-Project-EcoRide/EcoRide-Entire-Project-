const { route } = require('./registry');
const { validate, z, id } = require('../lib/validate');
const { requireUser } = require('../middleware/auth');
const c = require('../controllers/chat.controller');

const schemas = {
  id: z.object({ id }).strict(),
  list: z.object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(100) }).strict(),
  // An empty (or all-spaces) message is VALIDATION_FAILED here; one that is too long is MESSAGE_TOO_LONG, decided by the service.
  send: z.object({ body: z.string().trim().min(1, 'A message cannot be empty') }).strict(),
};

function register(router) {
  route(router, 'get', '/bookings/:id/messages', requireUser, validate({ params: schemas.id, query: schemas.list }), c.list);
  route(router, 'post', '/bookings/:id/messages', requireUser, validate({ params: schemas.id, body: schemas.send }), c.send);
}

module.exports = { register };
