// Loads the project-root .env and exposes the database settings.
// Secrets are never logged: errors name the missing keys, never their values.
const path = require('path');

const REQUIRED = ['DB_HOST', 'DB_APP_USER', 'DB_APP_PASSWORD', 'DB_NAME', 'DB_TEST_NAME'];

function loadConfig(env) {
  const missing = REQUIRED.filter(k => env[k] === undefined || env[k] === '');
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  return Object.freeze({
    db: Object.freeze({
      host: env.DB_HOST,
      ...(env.DB_PORT ? { port: Number(env.DB_PORT) } : {}), // optional, default 3306
      user: env.DB_APP_USER,
      password: env.DB_APP_PASSWORD,
      name: env.DB_NAME,
      testName: env.DB_TEST_NAME,
    }),
  });
}

// src/config -> src -> backend -> code -> project root
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '..', '..', '.env'), quiet: true });

module.exports = { ...loadConfig(process.env), loadConfig, REQUIRED };
