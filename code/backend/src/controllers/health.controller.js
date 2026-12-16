// GET /api/v1/health: the API and its database are up (used by the uptime monitor, NFR01).
const { AppError } = require('../lib/errors');
const { ok } = require('../lib/respond');
const { iso } = require('../lib/serialize');

async function health(req, res) {
  try {
    await req.deps.pool.query('SELECT 1');
  } catch (err) {
    req.log.warn({ err: err.code || err.message }, 'health check: database unreachable');
    throw new AppError('SERVICE_UNAVAILABLE', 'The database is not reachable.');
  }
  return ok(res, { status: 'ok', db: 'ok', time: iso(req.now) });
}

module.exports = { health };
