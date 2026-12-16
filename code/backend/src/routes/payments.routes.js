const { route } = require('./registry');
const { validate, z, id } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser, requireDriver } = require('../middleware/auth');
const c = require('../controllers/payments.controller');

// The repository counts a review in characters (code points), so does the check here: an emoji must not pass this and fail there.
const review = z.string().trim().refine(s => Array.from(s).length <= 500, 'The review can have at most 500 characters')
  .transform(s => (s === '' ? null : s));

const schemas = {
  id: z.object({ id }).strict(),
  empty: z.object({}).strict(),
  rating: z.object({ rating: z.number().int().min(1).max(5), review: review.optional() }).strict(),
  pending: z.object({ ...pageQuery }).strict(),
};

function register(router) {
  route(router, 'post', '/bookings/:id/pay', requireUser, validate({ params: schemas.id, body: schemas.empty }), c.pay);
  route(router, 'post', '/bookings/:id/cash/confirm', requireUser, validate({ params: schemas.id, body: schemas.empty }), c.confirmCash);
  // a driver whose role was suspended after the trip may still report a payment problem on it
  route(router, 'post', '/bookings/:id/cash/report-unpaid', requireDriver({ allowSuspended: true }), validate({ params: schemas.id, body: schemas.empty }), c.reportUnpaid);
  route(router, 'post', '/bookings/:id/rating', requireUser, validate({ params: schemas.id, body: schemas.rating }), c.rate);
  route(router, 'get', '/ratings/pending', requireUser, validate({ query: schemas.pending }), c.pending);
}

module.exports = { register };
