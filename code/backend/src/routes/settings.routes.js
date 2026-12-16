const { route } = require('./registry');
const { requireUser } = require('../middleware/auth');
const c = require('../controllers/settings.controller');

function register(router) {
  route(router, 'get', '/settings/public', requireUser, c.getPublic);
}

module.exports = { register };
