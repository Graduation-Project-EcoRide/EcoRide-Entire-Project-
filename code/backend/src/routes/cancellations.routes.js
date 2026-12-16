const { route } = require('./registry');
const { validate, z, id } = require('../lib/validate');
const { requireDriver } = require('../middleware/auth');
const reasonCodes = require('../config/reasonCodes');
const c = require('../controllers/cancellations.controller');

const schemas = {
  id: z.object({ id }).strict(),
  remove: z.object({ reasonCode: z.enum(reasonCodes.DRIVER_REMOVE) }).strict(),
  cancel: z.object({ reasonCode: z.enum(reasonCodes.DRIVER_CANCEL) }).strict(),
};

function register(router) {
  route(router, 'post', '/bookings/:id/remove', requireDriver(), validate({ params: schemas.id, body: schemas.remove }), c.remove);
  route(router, 'get', '/rides/:id/cancellation-preview', requireDriver(), validate({ params: schemas.id }), c.ridePreview);
  route(router, 'post', '/rides/:id/cancel', requireDriver(), validate({ params: schemas.id, body: schemas.cancel }), c.cancelRide);
}

module.exports = { register };
