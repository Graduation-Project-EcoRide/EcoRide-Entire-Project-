// Server settings (backend roadmap Part C2). The database settings stay in ./index.js.
// Errors name the bad keys, never their values. Later phases add their keys here.
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

// src/config -> src -> backend -> code -> project root (the same .env as ./index.js)
require('dotenv').config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });

const NODE_ENVS = ['development', 'test', 'production'];
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

function loadAppConfig(env = process.env) {
  const problems = [];
  const nodeEnv = env.NODE_ENV || 'development';
  if (!NODE_ENVS.includes(nodeEnv)) problems.push('NODE_ENV');

  const port = env.PORT === undefined || env.PORT === '' ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push('PORT');

  const trustProxy = env.TRUST_PROXY === undefined || env.TRUST_PROXY === '' ? 0 : Number(env.TRUST_PROXY);
  if (!Number.isInteger(trustProxy) || trustProxy < 0) problems.push('TRUST_PROXY');

  const logLevel = env.LOG_LEVEL || 'info';
  if (!LOG_LEVELS.includes(logLevel)) problems.push('LOG_LEVEL');

  const corsOrigins = (env.CORS_ORIGINS === undefined ? 'http://localhost:5173' : env.CORS_ORIGINS)
    .split(',').map(s => s.trim()).filter(Boolean);

  const jwtUserSecret = env.JWT_USER_SECRET || '';
  const jwtAdminSecret = env.JWT_ADMIN_SECRET || '';
  if (jwtUserSecret.length < 32) problems.push('JWT_USER_SECRET');
  if (jwtAdminSecret.length < 32) problems.push('JWT_ADMIN_SECRET');
  if (jwtUserSecret && jwtUserSecret === jwtAdminSecret) problems.push('JWT_ADMIN_SECRET (must differ from JWT_USER_SECRET)');

  // The scheduled jobs (B26). On by default; SCHEDULER_ENABLED=false turns them off (for example for a second server process, or while debugging).
  const schedulerRaw = (env.SCHEDULER_ENABLED === undefined || env.SCHEDULER_ENABLED === '' ? 'true' : String(env.SCHEDULER_ENABLED)).toLowerCase();
  if (!['true', 'false'].includes(schedulerRaw)) problems.push('SCHEDULER_ENABLED');
  const schedulerEnabled = schedulerRaw === 'true';

  const otpTransport = env.OTP_TRANSPORT || 'console';
  if (!['console', 'whatsapp'].includes(otpTransport)) problems.push('OTP_TRANSPORT');

  // The self-hosted maps (X4 section 1.4.5): http(s) URLs without a trailing slash.
  const mapUrl = key => {
    const v = (env[key] || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+/.test(v)) problems.push(key);
    return v;
  };
  const osrmUrl = mapUrl('OSRM_URL');
  const nominatimUrl = mapUrl('NOMINATIM_URL');

  // The Firebase key file: absolute, or relative to the project root. Only server.js and the smoke script need it.
  const firebaseServiceAccountPath = env.FIREBASE_SERVICE_ACCOUNT_PATH ? path.resolve(PROJECT_ROOT, env.FIREBASE_SERVICE_ACCOUNT_PATH) : null;

  // The map tile proxy (F53): the tile server (a URL template with {z}, {x} and {y}) and the User-Agent the backend sends it. The OSM tile
  // usage policy asks for an identifying User-Agent; TILE_USER_AGENT can add a contact for production.
  const tileUpstreamUrl = (env.TILE_UPSTREAM_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png').trim();
  if (!/^https?:\/\/\S+$/.test(tileUpstreamUrl) || !['{z}', '{x}', '{y}'].every(k => tileUpstreamUrl.includes(k))) problems.push('TILE_UPSTREAM_URL');
  const tileUserAgent = (env.TILE_USER_AGENT || 'EcoRide-tile-proxy/1.0').trim();
  if (!tileUserAgent) problems.push('TILE_USER_AGENT');

  // Private uploads: absolute, or relative to code/backend. Default code/backend/storage (git-ignored).
  const uploadDir = env.UPLOAD_DIR ? path.resolve(BACKEND_ROOT, env.UPLOAD_DIR) : path.join(BACKEND_ROOT, 'storage');

  if (problems.length) throw new Error(`Invalid environment variables: ${problems.join(', ')}`);
  if (otpTransport === 'console' && nodeEnv === 'production') throw new Error('OTP_TRANSPORT=console is not allowed in production');
  if (otpTransport === 'whatsapp') throw new Error('WhatsApp sender not built yet (B27)');

  return Object.freeze({
    nodeEnv,
    host: env.HOST || '0.0.0.0',
    port,
    corsOrigins: Object.freeze(corsOrigins),
    trustProxy,
    logLevel,
    jwtUserSecret,
    jwtAdminSecret,
    otpTransport,
    schedulerEnabled,
    osrmUrl,
    nominatimUrl,
    firebaseServiceAccountPath,
    uploadDir,
    tileUpstreamUrl,
    tileUserAgent,
  });
}

let cached = null;
// The config of this process, built on first use.
function appConfig() {
  if (!cached) cached = loadAppConfig(process.env);
  return cached;
}

module.exports = { loadAppConfig, appConfig, PROJECT_ROOT };
