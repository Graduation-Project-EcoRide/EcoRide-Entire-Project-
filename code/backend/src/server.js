// Starts the EcoRide API: real dependencies, the HTTP server, Socket.io, and (from later phases) the scheduler.
// The database is DB_NAME (ecoride). Starting with the environment variable DB_NAME=ecoride_test points it at the test database.
const http = require('http');
const { appConfig } = require('./config/app');
const { createLogger } = require('./lib/logger');
const { realClock } = require('./lib/clock');
const { createTokens } = require('./lib/tokens');
const { pool } = require('./db/pool');
const { createOtpSender } = require('./integrations/otp');
const { createFcmSender } = require('./integrations/push/fcm');
const { createNotifier } = require('./notifications/notifier');
const { attachSockets } = require('./sockets');
const { createScheduler } = require('./jobs/scheduler');
const { createApp } = require('./app');

function start() {
  const config = appConfig();
  const logger = createLogger(config.logLevel);
  // F59: the delivered project sends no push notifications (the app gets its notifications over Socket.io while it is open).
  // A Firebase key is therefore optional: without it the notifier simply skips the push step.
  const pushSender = config.firebaseServiceAccountPath ? createFcmSender({ serviceAccountPath: config.firebaseServiceAccountPath }) : null;
  if (!pushSender) logger.info('No FIREBASE_SERVICE_ACCOUNT_PATH: push notifications are off (F59); in-app notifications still work');
  const notifier = createNotifier({ pool, pushSender, logger, clock: realClock });
  const deps = {
    pool, clock: realClock, config, logger, pushSender, notifier,
    tokens: createTokens({ userSecret: config.jwtUserSecret, adminSecret: config.jwtAdminSecret }),
    otpSender: createOtpSender(config, logger),
  };
  const app = createApp(deps);
  const server = http.createServer(app);
  const io = attachSockets(server, app.locals.deps); // the app's finished deps: they include the tracker and the OTP service
  notifier.setIo(io);

  const scheduler = createScheduler({ pool, clock: realClock, notifier, tracker: app.locals.deps.tracker, logger });
  server.listen(config.port, config.host, () => {
    const { port } = server.address();
    logger.info(`EcoRide API listening on http://${config.host}:${port}`);
    if (config.schedulerEnabled) scheduler.start(); // after listening: the jobs share the process, the pool and the notifier
    else logger.info('SCHEDULER_ENABLED=false: the scheduled jobs are off');
  });

  let stopping = false;
  const shutdown = signal => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received, shutting down`);
    scheduler.stop();
    io.close(() => pool.end().finally(() => process.exit(0))); // also closes the HTTP server
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) start();

module.exports = { start };
