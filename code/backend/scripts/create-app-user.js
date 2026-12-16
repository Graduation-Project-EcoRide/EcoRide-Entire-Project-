// One-time setup (safe to re-run): creates ecoride_test and the least-privileged app user.
// Connects as root. The app user gets SELECT/INSERT/UPDATE/DELETE only (no DDL, no DROP).
const mysql = require('mysql2/promise');
const { rootConfig, need, ALLOWED_DATABASES } = require('./lib');

async function main() {
  const appUser = need('DB_APP_USER');
  const appPassword = need('DB_APP_PASSWORD');
  const testDb = need('DB_TEST_NAME');
  const conn = await mysql.createConnection(rootConfig());
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(testDb)} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    await conn.query("CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED WITH caching_sha2_password BY ?", [appUser, appPassword]);
    await conn.query("ALTER USER ?@'localhost' IDENTIFIED WITH caching_sha2_password BY ?", [appUser, appPassword]); // keeps .env and MySQL in sync on re-runs
    for (const db of ALLOWED_DATABASES) {
      await conn.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${mysql.escapeId(db)}.* TO ?@'localhost'`, [appUser]);
    }
    console.log(`OK: database "${testDb}" exists; user "${appUser}"@localhost has SELECT/INSERT/UPDATE/DELETE on ${ALLOWED_DATABASES.join(', ')}`);
  } finally {
    await conn.end();
  }
}

main().catch(err => { console.error('create-app-user failed:', err.message); process.exit(1); });
