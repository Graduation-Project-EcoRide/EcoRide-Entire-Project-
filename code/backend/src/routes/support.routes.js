const { route } = require('./registry');
const { validate, z, id } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const c = require('../controllers/support.controller');

const CATEGORIES = ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem'];
// The ticket may be multipart (with an evidence file), so every number arrives as text and is coerced.
const optionalId = z.coerce.number().int().min(1).max(2147483647).optional();

const schemas = {
  ticket: z.object({ category: z.enum(CATEGORIES), description: z.string().trim().min(1, 'Describe the problem').max(5000), bookingId: optionalId, rideId: optionalId }).strict(),
  id: z.object({ id }).strict(),
  mine: z.object({ ...pageQuery }).strict(),
};

function register(router) {
  route(router, 'post', '/support/tickets', requireUser, upload.single('evidence', ['jpeg', 'png', 'pdf'], { required: false }), validate({ body: schemas.ticket }), c.createTicket);
  route(router, 'get', '/support/tickets/mine', requireUser, validate({ query: schemas.mine }), c.mine);
  route(router, 'get', '/support/tickets/:id', requireUser, validate({ params: schemas.id }), c.getTicket);
}

module.exports = { register };
