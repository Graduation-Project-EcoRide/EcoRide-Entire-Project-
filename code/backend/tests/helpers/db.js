// Test helpers. `pool` is the least-privileged app user on ecoride_test.
// `rootConnection()` is for test set-up and inspection only (e.g. reading mysql.user, creating probe tables).
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '..', '..', '.env'), quiet: true });

const TEST_DB = process.env.DB_TEST_NAME;
if (!TEST_DB) throw new Error('DB_TEST_NAME missing in .env');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  ...(process.env.DB_PORT ? { port: Number(process.env.DB_PORT) } : {}),
  user: process.env.DB_APP_USER,
  password: process.env.DB_APP_PASSWORD,
  database: TEST_DB,
  timezone: 'Z',
  connectionLimit: 5,
});

function rootConnection() {
  return mysql.createConnection({ host: process.env.DB_HOST, ...(process.env.DB_PORT ? { port: Number(process.env.DB_PORT) } : {}), user: process.env.DB_USER, password: process.env.DB_PASSWORD });
}

module.exports = { pool, rootConnection, TEST_DB };
