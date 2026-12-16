const { route } = require('./registry');
const { validate, z, id, lng, lat, isoDateTime } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const c = require('../controllers/support.controller');

const CATEGORIES = ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem'];
// The ticket may be multipart (with an evidence file), so every number arrives as text and is coerced.
const optionalId = z.coerce.number().int().min(1).max(2147483647).optional();
const coordinate = schema => z.coerce.number().pipe(schema);

const schemas = {
  ticket: z.object({ category: z.enum(CATEGORIES), description: z.string().trim().min(1, 'Describe the problem').max(5000), bookingId: optionalId, rideId: optionalId }).strict(),
  id: z.object({ id }).strict(),
  mine: z.object({ ...pageQuery }).strict(),
  // exactly one of bookingId and rideId; a location needs both lng and lat
  sos: z.object({ bookingId: z.number().int().min(1).optional(), rideId: z.number().int().min(1).optional(), lng: coordinate(lng).optional(), lat: coordinate(lat).optional(), occurredAt: isoDateTime.optional() }).strict()
    .refine(b => (b.bookingId === undefined) !== (b.rideId === undefined), { message: 'Send exactly one of bookingId and rideId', path: ['bookingId'] })
    .refine(b => (b.lng === undefined) === (b.lat === undefined), { message: 'Send both lng and lat, or neither', path: ['lng'] }),
};

function register(router) {
  route(router, 'post', '/support/tickets', requireUser, upload.single('evidence', ['jpeg', 'png', 'pdf'], { required: false }), validate({ body: schemas.ticket }), c.createTicket);
  route(router, 'get', '/support/tickets/mine', requireUser, validate({ query: schemas.mine }), c.mine);
  route(router, 'get', '/support/tickets/:id', requireUser, validate({ params: schemas.id }), c.getTicket);
  route(router, 'post', '/support/sos', requireUser, validate({ body: schemas.sos }), c.sos);
}

module.exports = { register };
