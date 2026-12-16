const { route } = require('../registry');
const { validate, z, date } = require('../../lib/validate');
const { requireAdmin } = require('../../middleware/auth');
const c = require('../../controllers/admin/reports.controller');

// Jordan calendar dates; "from after to" is INVALID_RANGE, decided by the service.
const range = z.object({ from: date, to: date }).strict();
const anyAdmin = requireAdmin();

function register(router) {
  // revenue is money: Finance and the Super Admin only (FR05); the other reports are for every admin
  route(router, 'get', '/admin/reports/revenue', requireAdmin('finance', 'super_admin'), validate({ query: range }), c.revenue);
  route(router, 'get', '/admin/reports/active-users', anyAdmin, validate({ query: range }), c.activeUsers);
  route(router, 'get', '/admin/reports/completed-rides', anyAdmin, validate({ query: range }), c.completedRides);
  route(router, 'get', '/admin/reports/carbon', anyAdmin, validate({ query: range }), c.carbon);
  route(router, 'get', '/admin/dashboard/counts', anyAdmin, c.dashboardCounts);
}

module.exports = { register };
