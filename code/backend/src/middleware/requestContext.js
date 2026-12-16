// One clock reading per request (backend roadmap Part C6), in whole seconds (see lib/clock.js).
// Controllers pass req.now to services as `now`.
const { wholeSeconds } = require('../lib/clock');

module.exports = deps => (req, res, next) => {
  req.now = wholeSeconds(deps.clock.now());
  req.deps = deps;
  next();
};
