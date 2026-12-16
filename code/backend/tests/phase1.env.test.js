// Phase 1: environment and baseline (app user, test database, reset-db.js, run-checks.js).
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { pool, rootConnection, TEST_DB } = require('./helpers/db');
const { rewriteSql } = require('../scripts/reset-db');
const { parseChecks } = require('../scripts/run-checks');

const BACKEND = path.resolve(__dirname, '..');
const DB_DIR = path.resolve(BACKEND, '..', 'DataBase');
const fixture = name => path.join(__dirname, 'fixtures', name);
const runNode = (script, args, env = {}) => spawnSync(process.execPath, [path.join(BACKEND, 'scripts', script), ...args], { cwd: BACKEND, encoding: 'utf8', env: { ...process.env, ...env } });

let root;
async function tableList(db) {
  const [rows] = await root.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? ORDER BY 1', [db]);
  return rows.map(r => r.t);
}
async function expectMysqlError(promise, errno) {
  await expect(promise).rejects.toMatchObject({ errno });
}

beforeAll(async () => {
  root = await rootConnection();
  await root.query(`DROP TABLE IF EXISTS \`${TEST_DB}\`.phase1_probe`);
  await root.query(`CREATE TABLE \`${TEST_DB}\`.phase1_probe (id INT AUTO_INCREMENT PRIMARY KEY, v VARCHAR(10) NOT NULL)`);
});

afterAll(async () => {
  // Leave ecoride_test as the rest of the suite expects it.
  if (fs.existsSync(path.join(DB_DIR, 'schema.sql'))) {
    const args = ['ecoride_test'];
    if (fs.existsSync(path.join(DB_DIR, 'seed.sql'))) args.push('--seed');
    const r = runNode('reset-db.js', args);
    if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
  } else {
    await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await root.query(`CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  }
  await root.end();
  await pool.end();
});

describe('app user', () => {
  test('uses caching_sha2_password', async () => {
    const [rows] = await root.query("SELECT plugin FROM mysql.user WHERE user = ? AND host = 'localhost'", [process.env.DB_APP_USER]);
    expect(rows).toHaveLength(1);
    expect(rows[0].plugin).toBe('caching_sha2_password');
  });

  test('can SELECT, INSERT, UPDATE and DELETE in ecoride_test', async () => {
    const [ins] = await pool.query('INSERT INTO phase1_probe (v) VALUES (?)', ['a']);
    expect(ins.affectedRows).toBe(1);
    const [sel] = await pool.query('SELECT v FROM phase1_probe WHERE id = ?', [ins.insertId]);
    expect(sel[0].v).toBe('a');
    const [upd] = await pool.query('UPDATE phase1_probe SET v = ? WHERE id = ?', ['b', ins.insertId]);
    expect(upd.affectedRows).toBe(1);
    const [del] = await pool.query('DELETE FROM phase1_probe WHERE id = ?', [ins.insertId]);
    expect(del.affectedRows).toBe(1);
  });

  test('cannot run DDL: CREATE TABLE fails with 1142', async () => {
    await expectMysqlError(pool.query('CREATE TABLE t (i INT)'), 1142);
  });

  test('cannot DROP a table (1142), create or drop a database (1044), or read mysql.user (1142)', async () => {
    await expectMysqlError(pool.query('DROP TABLE phase1_probe'), 1142);
    await expectMysqlError(pool.query('CREATE DATABASE phase1_should_not_exist'), 1044);
    await expectMysqlError(pool.query(`DROP DATABASE \`${TEST_DB}\``), 1044);
    await expectMysqlError(pool.query('SELECT * FROM mysql.user'), 1142);
  });

  test('has grants on ecoride and ecoride_test only, with no DDL privileges', async () => {
    const [rows] = await root.query("SHOW GRANTS FOR ?@'localhost'", [process.env.DB_APP_USER]);
    const grants = rows.map(r => Object.values(r)[0]).filter(g => !g.startsWith('GRANT USAGE'));
    expect(grants).toHaveLength(2);
    expect(grants).toEqual(expect.arrayContaining([
      expect.stringMatching(/^GRANT SELECT, INSERT, UPDATE, DELETE ON `ecoride`\.\* TO /),
      expect.stringMatching(/^GRANT SELECT, INSERT, UPDATE, DELETE ON `ecoride_test`\.\* TO /),
    ]));
  });
});

describe('reset-db.js safety', () => {
  test('rewriteSql changes exactly the three database-name statements for ecoride_test', () => {
    const sql = fs.readFileSync(fixture('phase1-schema.sql'), 'utf8');
    const out = rewriteSql(sql, 'ecoride_test');
    expect(out).toContain('DROP DATABASE IF EXISTS ecoride_test;');
    expect(out).toContain('CREATE DATABASE ecoride_test CHARACTER SET utf8mb4');
    expect(out).toContain('USE ecoride_test;');
    expect(out).toContain('-- ecoride is mentioned in this comment on purpose'); // comments untouched
    expect(out).not.toMatch(/^(DROP DATABASE IF EXISTS|USE) ecoride;/m);
    expect(out).not.toMatch(/^CREATE DATABASE ecoride\s/m);
    // only those three lines differ
    const a = sql.split('\n'), b = out.split('\n');
    expect(b).toHaveLength(a.length);
    expect(a.filter((l, i) => l !== b[i])).toHaveLength(3);
  });

  test('rewriteSql leaves the SQL unchanged for ecoride and rejects other names', () => {
    const sql = fs.readFileSync(fixture('phase1-schema.sql'), 'utf8');
    expect(rewriteSql(sql, 'ecoride')).toBe(sql);
    expect(() => rewriteSql(sql, 'mysql')).toThrow(/must be one of/);
  });

  test('refuses to rebuild ecoride without --confirm-drop, and ecoride is unchanged', async () => {
    const before = await tableList('ecoride');
    const r = runNode('reset-db.js', ['ecoride', `--schema=${fixture('phase1-schema.sql')}`], { DB_PORT: '1' }); // unreachable port: it must refuse before connecting
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/Refusing to rebuild "ecoride"/);
    expect(await tableList('ecoride')).toEqual(before);
  });

  test('rejects databases other than ecoride and ecoride_test', () => {
    const r = runNode('reset-db.js', ['mysql']);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/must be one of/);
  });
});

describe('reset-db.js rebuilds ecoride_test', () => {
  test('works twice in a row, handles DELIMITER blocks, and keeps ecoride untouched', async () => {
    const ecorideBefore = await tableList('ecoride');
    for (let i = 0; i < 2; i++) {
      const r = runNode('reset-db.js', ['ecoride_test', `--schema=${fixture('phase1-schema.sql')}`]);
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(await tableList(TEST_DB)).toEqual(['fixture_item']);
      const [trg] = await root.query('SELECT trigger_name AS n FROM information_schema.triggers WHERE trigger_schema = ?', [TEST_DB]);
      expect(trg.map(t => t.n)).toEqual(['trg_fixture_no_delete']);
    }
    expect(await tableList('ecoride')).toEqual(ecorideBefore);
  });

  test('the app user still has access after the database was dropped and recreated', async () => {
    const [ins] = await pool.query("INSERT INTO fixture_item (name) VALUES ('x')");
    expect(ins.affectedRows).toBe(1);
    await expectMysqlError(pool.query('DELETE FROM fixture_item'), 1644); // trigger from the DELIMITER block works
  });

  test('exits non-zero when the SQL has an error', () => {
    const r = runNode('reset-db.js', ['ecoride_test', `--schema=${fixture('phase1-bad-schema.sql')}`]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/mysql exited with code/);
  });
});

describe('run-checks.js', () => {
  test('parseChecks splits on "-- check: <name>" lines', () => {
    const checks = parseChecks(fs.readFileSync(fixture('checks-fail.sql'), 'utf8'));
    expect(checks.map(c => c.name)).toEqual(['nothing_wrong', 'something_wrong']);
    expect(checks[1].sql).toBe('SELECT 42 AS problem');
  });

  test('exits 0 and prints PASS when no check returns rows', () => {
    const r = runNode('run-checks.js', ['ecoride_test', `--file=${fixture('checks-pass.sql')}`]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/PASS nothing_wrong/);
    expect(r.stdout).toMatch(/All 2 checks passed/);
  });

  test('exits 1 and prints FAIL with the rows when a check returns rows', () => {
    const r = runNode('run-checks.js', ['ecoride_test', `--file=${fixture('checks-fail.sql')}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/PASS nothing_wrong/);
    expect(r.stdout).toMatch(/FAIL something_wrong \(1 rows\)/);
    expect(r.stdout).toMatch(/1 of 2 checks FAILED/);
  });

  test('fails clearly when checks.sql is missing, and rejects other databases', () => {
    const missing = runNode('run-checks.js', ['ecoride_test', '--file=' + path.join(__dirname, 'fixtures', 'nope.sql')]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toMatch(/not found/);
    const bad = runNode('run-checks.js', ['mysql', `--file=${fixture('checks-pass.sql')}`]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/must be one of/);
  });
});
