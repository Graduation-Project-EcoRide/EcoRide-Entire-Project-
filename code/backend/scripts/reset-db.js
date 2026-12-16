// Rebuilds a database from code/DataBase/schema.sql (and seed.sql with --seed).
//   node scripts/reset-db.js <ecoride|ecoride_test> [--seed] [--confirm-drop] [--schema=<file>]
// The SQL files always say "ecoride"; for ecoride_test the name is rewritten in exactly three statements.
// Rebuilding "ecoride" drops it, so it is refused unless --confirm-drop is given (only after the owner says yes).
// --schema=<file> lets the tests use a small fixture instead of the real schema.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { DB_DIR, rootConfig, need, assertAllowedDatabase } = require('./lib');

function rewriteSql(sql, dbName) {
  assertAllowedDatabase(dbName);
  if (dbName === 'ecoride') return sql;
  return sql
    .replace(/^DROP DATABASE IF EXISTS ecoride;/gm, `DROP DATABASE IF EXISTS ${dbName};`)
    .replace(/^CREATE DATABASE ecoride(?=\s)/gm, `CREATE DATABASE ${dbName}`)
    .replace(/^USE ecoride;/gm, `USE ${dbName};`);
}

function parseArgs(argv) {
  const args = { db: null, seed: false, confirmDrop: false, schema: path.join(DB_DIR, 'schema.sql') };
  for (const a of argv) {
    if (a === '--seed') args.seed = true;
    else if (a === '--confirm-drop') args.confirmDrop = true;
    else if (a.startsWith('--schema=')) args.schema = path.resolve(a.slice('--schema='.length));
    else if (!a.startsWith('--') && !args.db) args.db = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.db) throw new Error('Usage: reset-db.js <ecoride|ecoride_test> [--seed] [--confirm-drop]');
  assertAllowedDatabase(args.db);
  return args;
}

function runMysql(sql) {
  const cfg = rootConfig();
  const result = spawnSync(need('MYSQL_BIN'),
    ['-h', cfg.host, ...(cfg.port ? ['--protocol=tcp', '-P', String(cfg.port)] : []), '-u', cfg.user, '--default-character-set=utf8mb4'],
    { input: sql, encoding: 'utf8', env: { ...process.env, MYSQL_PWD: cfg.password }, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`mysql exited with code ${result.status}: ${(result.stderr || '').trim()}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.db === 'ecoride' && !args.confirmDrop) {
    throw new Error('Refusing to rebuild "ecoride": it drops the database. Ask the owner, then pass --confirm-drop.');
  }
  const parts = [fs.readFileSync(args.schema, 'utf8')];
  if (args.seed) parts.push(fs.readFileSync(path.join(DB_DIR, 'seed.sql'), 'utf8'));
  runMysql(rewriteSql(parts.join('\n'), args.db));
  console.log(`OK: rebuilt "${args.db}" from ${path.basename(args.schema)}${args.seed ? ' + seed.sql' : ''}`);
}

if (require.main === module) {
  try { main(); } catch (err) { console.error('reset-db failed:', err.message); process.exit(1); }
}

module.exports = { rewriteSql, parseArgs };
