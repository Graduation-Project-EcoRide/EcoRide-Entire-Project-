// Runs once before the test suites: rebuilds ecoride_test (never ecoride) from the SQL files.
// schema.sql arrives in Phase 2 and seed.sql in Phase 4; until a file exists, that step is skipped.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

module.exports = async () => {
  const backend = path.resolve(__dirname, '..');
  const dbDir = path.resolve(backend, '..', 'DataBase');
  if (!fs.existsSync(path.join(dbDir, 'schema.sql'))) {
    console.log('\n[global-setup] schema.sql not found yet (Phase 2): ecoride_test not rebuilt');
    return;
  }
  const args = [path.join(backend, 'scripts', 'reset-db.js'), 'ecoride_test'];
  if (fs.existsSync(path.join(dbDir, 'seed.sql'))) args.push('--seed');
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`[global-setup] could not rebuild ecoride_test: ${r.stderr || r.stdout}`);
  console.log(`\n[global-setup] ${r.stdout.trim()}`);
};
