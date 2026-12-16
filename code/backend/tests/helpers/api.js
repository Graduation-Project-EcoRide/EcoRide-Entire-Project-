// Helpers for the API tests (backend roadmap Part C11).
// makeApp() builds the real app against ecoride_test with a fake clock, the approved fake senders (F16) and a silent logger.
const os = require('os');
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const config = require('../../src/config');
const { createPool } = require('../../src/db/pool');
const { loadAppConfig } = require('../../src/config/app');
const { createLogger } = require('../../src/lib/logger');
const { createApp } = require('../../src/app');
const { fakeOtpSender } = require('../fakes/otpSender');
const { fakePushSender } = require('../fakes/pushSender');

const BACKEND = path.resolve(__dirname, '..', '..');

// A clock tests can set and move. Starts at the real time unless told otherwise (seed "live" rows are relative to it).
function fakeClock(start = new Date()) {
  let t = Math.floor(new Date(start).getTime() / 1000) * 1000; // whole seconds, like the real clock (see src/lib/clock.js)
  return {
    now: () => new Date(t),
    set: d => { t = new Date(d).getTime(); },
    advance: ms => { t += ms; },
  };
}

// overrides: any deps to replace (pool, clock, config, logger, limits, ...). `env` overrides config keys.
async function makeApp(overrides = {}) {
  const pool = overrides.pool || createPool(config.db.testName);
  const dbName = pool.pool.config.connectionConfig.database;
  if (dbName !== config.db.testName) throw new Error(`makeApp refuses database "${dbName}": tests use ${config.db.testName} only`);
  const clock = overrides.clock || fakeClock();
  const uploadDir = overrides.uploadDir || path.join(os.tmpdir(), `ecoride-test-${process.pid}`);
  const appConfigValue = overrides.config || loadAppConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent', ...(overrides.env || {}) });
  const deps = {
    pool,
    clock,
    config: appConfigValue,
    logger: overrides.logger || createLogger('silent'),
    otpSender: overrides.otp || fakeOtpSender(),
    pushSender: overrides.push || fakePushSender(),
    uploadDir,
    ...overrides.deps,
  };
  const app = createApp(deps);
  return {
    app,
    deps: app.locals.deps,
    pool,
    clock,
    otp: deps.otpSender,
    push: deps.pushSender,
    tokens: app.locals.deps.tokens,
    // A token for a seed (or test) account with its current token_version.
    async userToken(id) {
      const [[u]] = await pool.query('SELECT id, token_version FROM `user` WHERE id = ?', [id]);
      return app.locals.deps.tokens.signUserToken(u).token;
    },
    async adminToken(id) {
      const [[a]] = await pool.query('SELECT id, role, token_version FROM `admin` WHERE id = ?', [id]);
      return app.locals.deps.tokens.signAdminToken(a).token;
    },
    async close() {
      if (!overrides.pool) await pool.end();
      fs.rmSync(uploadDir, { recursive: true, force: true });
    },
  };
}

// Rebuilds ecoride_test from schema.sql + seed.sql. Every API test file that commits calls it in afterAll.
function rebuildTestDb() {
  const r = spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'reset-db.js'), 'ecoride_test', '--seed'], { cwd: BACKEND, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not rebuild ecoride_test: ${r.stderr || r.stdout}`);
}

module.exports = { makeApp, fakeClock, rebuildTestDb, BACKEND };
