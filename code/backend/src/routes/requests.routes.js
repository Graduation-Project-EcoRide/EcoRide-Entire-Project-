const { route } = require('./registry');
const { validate, z, id } = require('../lib/validate');
const { requireDriver } = require('../middleware/auth');
const reasonCodes = require('../config/reasonCodes');
const c = require('../controllers/requests.controller');

const STATUSES = ['pending', 'accepted', 'rejected', 'expired', 'cancelled', 'on_board', 'no_show', 'completed'];
const schemas = {
  id: z.object({ id }).strict(),
  list: z.object({ status: z.enum(STATUSES).optional() }).strict(),
  empty: z.object({}).strict(),
  reject: z.object({ reasonCode: z.enum(reasonCodes.REQUEST_REJECT) }).strict(),
};

function register(router) {
  route(router, 'get', '/rides/:id/requests', requireDriver(), validate({ params: schemas.id }), c.listRequests);
  route(router, 'get', '/rides/:id/bookings', requireDriver(), validate({ params: schemas.id, query: schemas.list }), c.listBookings);
  route(router, 'post', '/bookings/:id/accept', requireDriver(), validate({ params: schemas.id, body: schemas.empty }), c.accept);
  route(router, 'post', '/bookings/:id/reject', requireDriver(), validate({ params: schemas.id, body: schemas.reject }), c.reject);
}

module.exports = { register };
