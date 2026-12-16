const { route } = require('./registry');
const c = require('../controllers/health.controller');

function register(router) {
  route(router, 'get', '/health', c.health);
}

module.exports = { register };
