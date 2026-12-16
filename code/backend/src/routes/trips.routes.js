const { route } = require('./registry');
const { validate, z, id, lng, lat } = require('../lib/validate');
const { requireUser, requireDriver } = require('../middleware/auth');
const c = require('../controllers/trips.controller');

const schemas = {
  id: z.object({ id }).strict(),
  empty: z.object({}).strict(),
  // anything but `true` is refused by the service with LOCATION_PERMISSION_REQUIRED, so the app gets a specific code
  start: z.object({ backgroundLocationGranted: z.boolean() }).strict(),
  arrived: z.object({ lng, lat }).strict(),
};

// A ride in progress may finish even when the driver was suspended meanwhile (services/suspension.js), so the steps of the trip allow it.
const finishing = requireDriver({ allowSuspended: true });

function register(router) {
  route(router, 'post', '/rides/:id/start', requireDriver(), validate({ params: schemas.id, body: schemas.start }), c.start);
  route(router, 'get', '/rides/:id/location', requireUser, validate({ params: schemas.id }), c.location);
  route(router, 'post', '/bookings/:id/arrived', finishing, validate({ params: schemas.id, body: schemas.arrived }), c.arrived);
  route(router, 'post', '/bookings/:id/on-board', finishing, validate({ params: schemas.id, body: schemas.empty }), c.onBoard);
  route(router, 'post', '/bookings/:id/no-show', finishing, validate({ params: schemas.id, body: schemas.empty }), c.noShow);
  route(router, 'post', '/bookings/:id/drop-off', finishing, validate({ params: schemas.id, body: schemas.empty }), c.dropOff);
  route(router, 'post', '/rides/:id/end', finishing, validate({ params: schemas.id, body: schemas.empty }), c.end);
}

module.exports = { register };
