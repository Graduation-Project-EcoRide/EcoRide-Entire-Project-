// Builds the /api/v1 router from every *.routes.js module. Each module exports register(router, deps).
const express = require('express');

const MODULES = [
  require('./health.routes'),
  require('./admin/auth.routes'),
  require('./auth.routes'),
  require('./me.routes'),
  require('./driver.routes'),
  require('./admin/verification.routes'),
  require('./admin/superAdmin.routes'),
  require('./settings.routes'),
  require('./wallet.routes'),
  require('./admin/finance.routes'),
  require('./admin/support.routes'),
  require('./admin/moderation.routes'),
  require('./admin/reports.routes'),
  require('./geo.routes'),
  require('./rides.routes'),
  require('./bookings.routes'),
  require('./requests.routes'),
  require('./cancellations.routes'),
  require('./trips.routes'),
  require('./payments.routes'),
  require('./chat.routes'),
  require('./support.routes'),
];

function buildRouter(deps) {
  const router = express.Router();
  for (const m of MODULES) m.register(router, deps);
  return router;
}

module.exports = { buildRouter };
