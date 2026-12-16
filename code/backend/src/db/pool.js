// mysql2 pool. Every connection runs in UTC, DECIMAL values come back as strings.
const mysql = require('mysql2/promise');
const config = require('../config');

function createPool(dbName, options = {}) {
  const pool = mysql.createPool({
    host: config.db.host,
    ...(config.db.port ? { port: config.db.port } : {}),
    user: config.db.user,
    password: config.db.password,
    database: dbName,
    timezone: 'Z',
    decimalNumbers: false,
    connectionLimit: 10,
    ...options,
  });
  // Runs once for each new physical connection, before it is handed out (commands on a connection run in order).
  pool.pool.on('connection', conn => { conn.query("SET time_zone = '+00:00'"); });
  return pool;
}

// The pool for the real database. Connections are opened only when it is first used.
const pool = createPool(config.db.name);

module.exports = { createPool, pool };
