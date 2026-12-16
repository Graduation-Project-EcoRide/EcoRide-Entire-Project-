// Shared helpers for the database scripts. Credentials come only from the project-root .env.
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const DB_DIR = path.join(ROOT, 'code', 'DataBase');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const ALLOWED_DATABASES = ['ecoride', 'ecoride_test'];

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} in .env`);
  return v;
}

// DB_PORT is optional (default 3306). Set it, with MYSQL_BIN, to run against a second server, for example MySQL 8.4 beside 8.0.
const portSetting = () => (process.env.DB_PORT ? { port: Number(process.env.DB_PORT) } : {});

// Admin (root) connection settings: used only by the setup and reset scripts.
function rootConfig() {
  return { host: need('DB_HOST'), ...portSetting(), user: need('DB_USER'), password: need('DB_PASSWORD') };
}

// Application user settings: the least-privileged account used by the backend, tests and checks.
function appConfig() {
  return { host: need('DB_HOST'), ...portSetting(), user: need('DB_APP_USER'), password: need('DB_APP_PASSWORD') };
}

function assertAllowedDatabase(name) {
  if (!ALLOWED_DATABASES.includes(name)) {
    throw new Error(`Database must be one of: ${ALLOWED_DATABASES.join(', ')} (got "${name}")`);
  }
}

module.exports = { portSetting, ROOT, DB_DIR, ALLOWED_DATABASES, need, rootConfig, appConfig, assertAllowedDatabase };
