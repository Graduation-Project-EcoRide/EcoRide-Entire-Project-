const { route } = require('./registry');
const { validate, z, place, lng, lat, date, id } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser } = require('../middleware/auth');
const c = require('../controllers/bookings.controller');

const coord = schema => z.coerce.number().pipe(schema);
const method = z.enum(['wallet', 'cash']);

const schemas = {
  id: z.object({ id }).strict(),
  search: z.object({ pickupLng: coord(lng), pickupLat: coord(lat), dropoffLng: coord(lng), dropoffLat: coord(lat), date }).strict()
    .transform(q => ({ pickup: { lng: q.pickupLng, lat: q.pickupLat }, dropoff: { lng: q.dropoffLng, lat: q.dropoffLat }, date: q.date })),
  request: z.object({ rideId: id, pickup: place, dropoff: place, paymentMethod: method }).strict(),
  paymentMethod: z.object({ paymentMethod: method }).strict(),
  mine: z.object({ ...pageQuery, status: z.enum(['active', 'past', 'all']).default('active') }).strict(),
};

// GET /rides/search is registered from rides.routes.js BEFORE /rides/:id (otherwise "search" would be read as an id).
function registerSearch(router) {
  route(router, 'get', '/rides/search', requireUser, validate({ query: schemas.search }), c.search);
}

function register(router) {
  route(router, 'post', '/bookings', requireUser, validate({ body: schemas.request }), c.request);
  route(router, 'get', '/bookings/mine', requireUser, validate({ query: schemas.mine }), c.mine);
  route(router, 'get', '/bookings/:id', requireUser, validate({ params: schemas.id }), c.get);
  route(router, 'get', '/bookings/:id/cancellation-preview', requireUser, validate({ params: schemas.id }), c.cancellationPreview);
  route(router, 'post', '/bookings/:id/cancel', requireUser, validate({ params: schemas.id }), c.cancel);
  route(router, 'patch', '/bookings/:id/payment-method', requireUser, validate({ params: schemas.id, body: schemas.paymentMethod }), c.paymentMethod);
}

module.exports = { register, registerSearch };
