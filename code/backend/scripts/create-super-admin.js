// Creates the first Super Admin (FR04: "the first Super Admin account is created at deployment").
//   NEW_ADMIN_PASSWORD=<password> npm run admin:create-super -- --db <ecoride|ecoride_test> --username <u> --full-name "<name>"
// The password comes from the environment variable only, never from an argument (it would show in the shell history).
// Refuses when an active super admin already exists. Connects as the app user.
const mysql = require('mysql2/promise');
const { appConfig, assertAllowedDatabase } = require('./lib');
const password = require('../src/lib/password');
const { z } = require('../src/lib/validate');
const adminRepo = require('../src/db/adminRepo');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const schema = z.object({
  db: z.string(),
  username: z.string().regex(/^[a-z0-9_.]{3,50}$/, 'username: 3 to 50 characters, a-z, 0-9, _ and .'),
  fullName: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(64).regex(/[A-Za-z]/, 'password needs a letter').regex(/\d/, 'password needs a digit'),
});

async function main() {
  const parsed = schema.safeParse({ db: arg('db'), username: arg('username'), fullName: arg('full-name'), password: process.env.NEW_ADMIN_PASSWORD });
  if (!parsed.success) {
    console.error('Invalid input:\n' + parsed.error.issues.map(i => `  ${i.path.join('.') || 'input'}: ${i.message}`).join('\n'));
    console.error('Usage: NEW_ADMIN_PASSWORD=<password> npm run admin:create-super -- --db <ecoride|ecoride_test> --username <u> --full-name "<name>"');
    return 1;
  }
  const { db, username, fullName } = parsed.data;
  assertAllowedDatabase(db);
  const conn = await mysql.createConnection({ ...appConfig(), database: db, timezone: 'Z' });
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.beginTransaction();
    const [active] = await conn.query("SELECT id FROM `admin` WHERE role = 'super_admin' AND is_active = 1 LIMIT 1 FOR UPDATE");
    if (active.length) { await conn.rollback(); console.error('An active super admin already exists'); return 1; }
    const id = await adminRepo.create(conn, { fullName, username, passwordHash: await password.hash(parsed.data.password), role: 'super_admin' });
    await conn.commit();
    console.log(`Created super admin ${username} (id ${id}) in ${db}`);
    return 0;
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error(err.errno === 1062 ? `The username "${username}" is already taken` : `Could not create the admin: ${err.message}`);
    return 1;
  } finally {
    await conn.end();
  }
}

main().then(code => { process.exitCode = code; }, err => { console.error(err.message); process.exitCode = 1; });
