// Runs the consistency checks in code/DataBase/checks.sql as the app user.
//   node scripts/run-checks.js [ecoride|ecoride_test] [--file=<checks.sql>]      (default database: ecoride_test)
// Each check starts with a line "-- check: <name>" followed by one query that returns rows ONLY when something is wrong.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { DB_DIR, appConfig, assertAllowedDatabase, need } = require('./lib');

function parseChecks(sql) {
  const checks = [];
  let current = null;
  for (const line of sql.split(/\r?\n/)) {
    const m = line.match(/^--\s*check:\s*(\S+)\s*$/);
    if (m) { current = { name: m[1], sql: '' }; checks.push(current); }
    else if (current) current.sql += line + '\n';
  }
  for (const c of checks) c.sql = c.sql.trim().replace(/;\s*$/, '');
  return checks.filter(c => c.sql.length > 0);
}

async function runChecks(dbName, checks) {
  const conn = await mysql.createConnection({ ...appConfig(), database: dbName, timezone: 'Z' });
  const failures = [];
  try {
    await conn.query("SET time_zone = '+00:00'");
    for (const c of checks) {
      const [rows] = await conn.query(c.sql);
      if (rows.length === 0) console.log(`PASS ${c.name}`);
      else { console.log(`FAIL ${c.name} (${rows.length} rows)`); console.table(rows); failures.push(c.name); }
    }
  } finally {
    await conn.end();
  }
  return failures;
}

async function main() {
  let db = need('DB_TEST_NAME');
  let file = path.join(DB_DIR, 'checks.sql');
  for (const a of process.argv.slice(2)) {
    if (a.startsWith('--file=')) file = path.resolve(a.slice('--file='.length));
    else if (!a.startsWith('--')) db = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  assertAllowedDatabase(db);
  if (!fs.existsSync(file)) throw new Error(`${file} not found (checks.sql is written in Phase 2)`);
  const checks = parseChecks(fs.readFileSync(file, 'utf8'));
  if (checks.length === 0) throw new Error(`No "-- check: <name>" queries found in ${file}`);
  const failures = await runChecks(db, checks);
  console.log(failures.length ? `\n${failures.length} of ${checks.length} checks FAILED on ${db}` : `\nAll ${checks.length} checks passed on ${db}`);
  process.exit(failures.length ? 1 : 0);
}

if (require.main === module) {
  main().catch(err => { console.error('run-checks failed:', err.message); process.exit(1); });
}

module.exports = { parseChecks };
