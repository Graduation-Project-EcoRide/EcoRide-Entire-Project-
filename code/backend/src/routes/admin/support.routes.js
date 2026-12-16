const { route } = require('../registry');
const { validate, z, id, reason } = require('../../lib/validate');
const { pageQuery } = require('../../lib/pagination');
const { requireAdmin } = require('../../middleware/auth');
const c = require('../../controllers/admin/support.controller');

const support = requireAdmin('support');
const STATUSES = ['open', 'on_hold', 'escalated', 'resolved', 'merged'];
const CATEGORIES = ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem', 'sos', 'system_review'];

const schemas = {
  id: z.object({ id }).strict(),
  queue: z.object({ ...pageQuery, status: z.enum(STATUSES).optional(), category: z.enum(CATEGORIES).optional(), priority: z.enum(['normal', 'high']).optional() }).strict(),
  status: z.object({ status: z.enum(['open', 'on_hold', 'escalated']), reason }).strict(),
  merge: z.object({ intoTicketId: id, reason }).strict(),
  resolve: z.object({ resolution: z.string().trim().min(1, 'A resolution is required').max(1000) }).strict(),
  cash: z.object({ outcome: z.enum(['paid', 'defaulted']), reason }).strict(),
  reason: z.object({ reason }).strict(),
};

function register(router) {
  route(router, 'get', '/admin/support/tickets', support, validate({ query: schemas.queue }), c.queue);
  route(router, 'get', '/admin/support/tickets/:id', support, validate({ params: schemas.id }), c.getTicket);
  route(router, 'get', '/admin/support/tickets/:id/evidence', support, validate({ params: schemas.id }), c.evidence);
  route(router, 'post', '/admin/support/tickets/:id/status', support, validate({ params: schemas.id, body: schemas.status }), c.setStatus);
  route(router, 'post', '/admin/support/tickets/:id/merge', support, validate({ params: schemas.id, body: schemas.merge }), c.merge);
  route(router, 'post', '/admin/support/tickets/:id/resolve', support, validate({ params: schemas.id, body: schemas.resolve }), c.resolve);
  route(router, 'post', '/admin/support/bookings/:id/cash-decision', support, validate({ params: schemas.id, body: schemas.cash }), c.cashDecision);
  route(router, 'post', '/admin/support/bookings/:id/reverse-no-show', support, validate({ params: schemas.id, body: schemas.reason }), c.reverseNoShow);
  route(router, 'post', '/admin/support/bookings/:id/reverse-compensation', support, validate({ params: schemas.id, body: schemas.reason }), c.reverseCompensation);
  route(router, 'post', '/admin/support/bookings/:id/refund-fare', support, validate({ params: schemas.id, body: schemas.reason }), c.refundFare);
}

module.exports = { register };
