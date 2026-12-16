// createApp(deps) builds the Express app without listening, so tests and server.js share it.
// deps: { pool, clock, config?, logger? } plus the services later phases add (notifier, maps, otpSender, ...).
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const { appConfig } = require('./config/app');
const { createLogger } = require('./lib/logger');
const { createTokens } = require('./lib/tokens');
const { makeLimiters } = require('./middleware/rateLimits');
const { createOtpService } = require('./services/otpService');
const { createNotifier } = require('./notifications/notifier');
const { createFileStore } = require('./lib/files');
const { createTracker } = require('./sockets/tracker');
const { createOsrm } = require('./integrations/osrm');
const { createNominatim } = require('./integrations/nominatim');
const { createTileProxy } = require('./integrations/tiles');
const requestContext = require('./middleware/requestContext');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const { buildRouter } = require('./routes');

const OPENAPI_PATH = path.resolve(__dirname, '..', 'docs', 'openapi.yaml');
const loadSpec = () => YAML.parse(fs.readFileSync(OPENAPI_PATH, 'utf8'));

function createApp(input) {
  if (!input || !input.pool) throw new TypeError('createApp needs deps.pool');
  if (!input.clock || typeof input.clock.now !== 'function') throw new TypeError('createApp needs deps.clock');
  const config = input.config || appConfig();
  const deps = { ...input, config, logger: input.logger || createLogger(config.logLevel) };
  deps.tokens = input.tokens || createTokens({ userSecret: config.jwtUserSecret, adminSecret: config.jwtAdminSecret });
  deps.uploadDir = input.uploadDir || config.uploadDir;
  deps.files = input.files || createFileStore(deps.uploadDir);
  deps.maps = input.maps || { osrm: createOsrm({ baseUrl: config.osrmUrl }), nominatim: createNominatim({ baseUrl: config.nominatimUrl }) };
  // The map tiles (F53), cached next to the uploads.
  deps.tiles = input.tiles || createTileProxy({ upstream: config.tileUpstreamUrl, userAgent: config.tileUserAgent, cacheDir: path.join(deps.uploadDir, 'tiles') });
  deps.limiters = input.limiters || makeLimiters(input.limits);
  // The notifier needs the Socket.io server, which exists only once the HTTP server does: server.js and the socket tests call notifier.setIo(io).
  deps.notifier = input.notifier || createNotifier({ pool: deps.pool, io: input.io || null, pushSender: input.pushSender || null, logger: deps.logger, clock: deps.clock });
  // The live driver locations of the rides in progress (B18). It sends through the notifier, so the notifier must exist first.
  deps.tracker = input.tracker || createTracker({ pool: deps.pool, logger: deps.logger, notifier: deps.notifier });
  if (input.otpSender) deps.otpService = input.otpService || createOtpService({ pool: deps.pool, otpSender: input.otpSender });

  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  }));
  app.use(pinoHttp({ logger: deps.logger }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestContext(deps));

  app.use('/api/v1', buildRouter(deps));

  const spec = loadSpec();
  app.get('/api/openapi.json', (req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));

  app.use(notFound);
  app.use(errorHandler);
  app.locals.deps = deps;
  return app;
}

module.exports = { createApp, loadSpec, OPENAPI_PATH };
