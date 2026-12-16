const { route } = require('./registry');
const { validate, z, place, isoDateTime, id } = require('../lib/validate');
const { pageQuery } = require('../lib/pagination');
const { requireUser, requireDriver } = require('../middleware/auth');
const { MAX_STOPS } = require('../config/rules');
const c = require('../controllers/rides.controller');
const { registerSearch } = require('./bookings.routes');

const stops = z.array(place).max(MAX_STOPS);
const seats = z.number().int().min(1);

const schemas = {
  id: z.object({ id }).strict(),
  create: z.object({ start: place, end: place, stops: stops.optional(), departureAt: isoDateTime, seats }).strict(),
  // any of the fields; at least one. `stops: []` removes the stops.
  edit: z.object({ start: place.optional(), end: place.optional(), stops: stops.optional(), departureAt: isoDateTime.optional(), seats: seats.optional() }).strict()
    .refine(b => Object.keys(b).length > 0, { message: 'Send at least one field to change' }),
  mine: z.object({ ...pageQuery, status: z.enum(['upcoming', 'past', 'all']).default('upcoming') }).strict(),
};

function register(router) {
  route(router, 'post', '/rides', requireDriver(), validate({ body: schemas.create }), c.create);
  registerSearch(router); // before /rides/:id
  // a driver whose role is suspended can still see their rides
  route(router, 'get', '/rides/mine', requireDriver({ allowSuspended: true }), validate({ query: schemas.mine }), c.mine);
  route(router, 'get', '/rides/:id', requireUser, validate({ params: schemas.id }), c.get);
  route(router, 'patch', '/rides/:id', requireDriver(), validate({ params: schemas.id, body: schemas.edit }), c.edit);
}

module.exports = { register };
