// Backend phase B3: tokens, requireUser / requireDriver / requireAdmin, admin login and own account, the script, login rate limit.
const path = require('path');
const express = require('express');
const request = require('supertest');
const { spawnSync } = require('child_process');
const { makeApp, rebuildTestDb, BACKEND } = require('../helpers/api');
const requestContext = require('../../src/middleware/requestContext');
const notFound = require('../../src/middleware/notFound');
const errorHandler = require('../../src/middleware/errorHandler');
const { requireUser, requireDriver, requireAdmin } = require('../../src/middleware/auth');
const adminRepo = require('../../src/db/adminRepo');
const password = require('../../src/lib/password');

let ctx;
const SUPER = 1, SUPPORT = 2, FINANCE = 3, VERIFICATION = 4;
const LAYLA = 1, SARA = 3, KHALED = 4, RAMI = 6, DANA = 7, DELETED = 8, LINA = 9;
const login = (app, username, pw = 'Test@1234') => request(app).post('/api/v1/admin/auth/login').send({ username, password: pw });
const auth = token => ({ Authorization: `Bearer ${token}` });

// A throw-away app that mounts the REAL middleware on test-only routes.
function probeApp(deps) {
  const app = express();
  app.use(requestContext(deps));
  const r = express.Router();
  r.get('/user', requireUser, (req, res) => res.json({ id: req.userId }));
  r.get('/driver', requireDriver(), (req, res) => res.json({ id: req.userId, status: req.driver.driver_status }));
  r.get('/driver-susp', requireDriver({ allowSuspended: true }), (req, res) => res.json({ id: req.userId }));
  r.get('/finance', requireAdmin('finance'), (req, res) => res.json({ id: req.admin.id }));
  r.get('/any-admin', requireAdmin(), (req, res) => res.json({ id: req.admin.id }));
  app.use('/probe', r);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

beforeAll(async () => { ctx = await makeApp(); });
afterAll(async () => { await ctx.close(); rebuildTestDb(); });

describe('admin login', () => {
  test('right password -> 200 with the role; wrong password and unknown username -> the same 401', async () => {
    const ok = await login(ctx.app, 'super');
    expect(ok.status).toBe(200);
    expect(ok.body.data.admin).toEqual({ id: SUPER, fullName: 'Super Admin', username: 'super', role: 'super_admin' });
    expect(new Date(ok.body.data.expiresAt).getTime() - Date.now()).toBeGreaterThan(7.9 * 3600 * 1000);
    expect(new Date(ok.body.data.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(8 * 3600 * 1000);

    const wrong = await login(ctx.app, 'super', 'Wrong@1234');
    const unknown = await login(ctx.app, 'nobody');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error).toEqual({ code: 'INVALID_CREDENTIALS', message: 'Wrong username or password' });
  });

  test('a deactivated admin with the right password -> 403 ACCOUNT_DEACTIVATED', async () => {
    const res = await login(ctx.app, 'support_old');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    expect((await login(ctx.app, 'support_old', 'Wrong@1234')).status).toBe(401);
  });

  test('missing or extra fields -> 422', async () => {
    expect((await request(ctx.app).post('/api/v1/admin/auth/login').send({ username: 'super' })).status).toBe(422);
    expect((await request(ctx.app).post('/api/v1/admin/auth/login').send({ username: 'super', password: 'x', extra: 1 })).status).toBe(422);
  });
});

describe('admin tokens', () => {
  test('a token works on GET /admin/me; bad tokens do not', async () => {
    const token = (await login(ctx.app, 'support')).body.data.token;
    const me = await request(ctx.app).get('/api/v1/admin/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.data).toEqual({ id: SUPPORT, fullName: 'Support Admin', username: 'support', role: 'support' });

    expect((await request(ctx.app).get('/api/v1/admin/me')).status).toBe(401);
    expect((await request(ctx.app).get('/api/v1/admin/me').set('Authorization', 'Token abc')).status).toBe(401);

    const expired = ctx.tokens.signRaw({ sub: SUPPORT, typ: 'admin', role: 'support', tv: 0 }, 'admin', -10);
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(expired))).status).toBe(401);

    const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(tampered))).status).toBe(401);

    const userToken = await ctx.userToken(KHALED);
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(userToken))).status).toBe(401);
  });

  test('logout-all ends every older token and is audited', async () => {
    const old = await ctx.adminToken(FINANCE);
    const out = await request(ctx.app).post('/api/v1/admin/auth/logout-all').set(auth(old));
    expect(out.status).toBe(204);
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(old))).status).toBe(401);
    const [rows] = await ctx.pool.query("SELECT target_id FROM audit_log WHERE admin_id = ? AND action = 'logout_all'", [FINANCE]);
    expect(rows).toHaveLength(1);
    expect((await login(ctx.app, 'finance')).status).toBe(200); // signing in again works
  });

  test('deactivating an admin ends its tokens', async () => {
    const id = await adminRepo.create(ctx.pool, { fullName: 'Temp', username: 'temp_admin', passwordHash: await password.hash('Temp1234'), role: 'support' });
    const token = (await login(ctx.app, 'temp_admin', 'Temp1234')).body.data.token;
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(token))).status).toBe(200);
    await adminRepo.setActive(ctx.pool, id, false);
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(token))).status).toBe(401);
    expect((await login(ctx.app, 'temp_admin', 'Temp1234')).body.error.code).toBe('ACCOUNT_DEACTIVATED');
  });

  test('own password: wrong current -> 422 INVALID_PASSWORD; right current -> new token, old token dead, audited', async () => {
    const old = (await login(ctx.app, 'verification')).body.data.token;
    const bad = await request(ctx.app).post('/api/v1/admin/me/password').set(auth(old)).send({ currentPassword: 'Nope@1234', newPassword: 'NewPass123' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('INVALID_PASSWORD');

    const weak = await request(ctx.app).post('/api/v1/admin/me/password').set(auth(old)).send({ currentPassword: 'Test@1234', newPassword: 'short' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_FAILED');

    const ok = await request(ctx.app).post('/api/v1/admin/me/password').set(auth(old)).send({ currentPassword: 'Test@1234', newPassword: 'NewPass123' });
    expect(ok.status).toBe(200);
    const fresh = ok.body.data.token;
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(old))).status).toBe(401);
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(fresh))).status).toBe(200);
    expect((await login(ctx.app, 'verification', 'Test@1234')).status).toBe(401);
    expect((await login(ctx.app, 'verification', 'NewPass123')).status).toBe(200);
    const [rows] = await ctx.pool.query("SELECT 1 FROM audit_log WHERE admin_id = ? AND action = 'change_own_password'", [VERIFICATION]);
    expect(rows).toHaveLength(1);
  });
});

describe('roles', () => {
  test('requireAdmin(role): the right role passes, another is refused with 403 and an access_denied audit row', async () => {
    const probe = probeApp(ctx.deps);
    const finance = await ctx.adminToken(FINANCE);
    expect((await request(probe).get('/probe/finance').set(auth(finance))).status).toBe(200);

    const support = await ctx.adminToken(SUPPORT);
    const res = await request(probe).get('/probe/finance').set(auth(support));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    const [rows] = await ctx.pool.query("SELECT target_type, reason FROM audit_log WHERE admin_id = ? AND action = 'access_denied'", [SUPPORT]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ target_type: 'endpoint', reason: 'GET /probe/finance' });
  });

  test('there is no superuser: super_admin is refused on a finance route', async () => {
    const probe = probeApp(ctx.deps);
    const res = await request(probe).get('/probe/finance').set(auth(await ctx.adminToken(SUPER)));
    expect(res.status).toBe(403);
  });

  test('an unauthenticated request to an admin route -> 401 and no audit row', async () => {
    const probe = probeApp(ctx.deps);
    const before = (await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'access_denied'"))[0][0].n;
    expect((await request(probe).get('/probe/finance')).status).toBe(401);
    const after = (await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'access_denied'"))[0][0].n;
    expect(after).toBe(before);
  });
});

describe('users and drivers', () => {
  const get = async (path, id) => request(probeApp(ctx.deps)).get(path).set(auth(await ctx.userToken(id)));

  test('requireUser by account status', async () => {
    expect((await get('/probe/user', KHALED)).body).toEqual({ id: KHALED });
    const lina = await get('/probe/user', LINA);
    expect([lina.status, lina.body.error.code]).toEqual([403, 'ACCOUNT_NOT_VERIFIED']);
    const rami = await get('/probe/user', RAMI);
    expect([rami.status, rami.body.error.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    const dana = await get('/probe/user', DANA);
    expect([dana.status, dana.body.error.code]).toEqual([403, 'ACCOUNT_BANNED']);
    const deleted = await get('/probe/user', DELETED);
    expect([deleted.status, deleted.body.error.code]).toEqual([401, 'UNAUTHENTICATED']);
  });

  test('a token with an older token_version is refused', async () => {
    const old = await ctx.userToken(SARA);
    await ctx.pool.query('UPDATE `user` SET token_version = token_version + 1 WHERE id = ?', [SARA]);
    const res = await request(probeApp(ctx.deps)).get('/probe/user').set(auth(old));
    expect(res.status).toBe(401);
    expect((await get('/probe/user', SARA)).status).toBe(200);
  });

  test('an admin token on a user route and a user token on an admin route are both 401', async () => {
    const probe = probeApp(ctx.deps);
    expect((await request(probe).get('/probe/user').set(auth(await ctx.adminToken(SUPPORT)))).status).toBe(401);
    expect((await request(probe).get('/probe/any-admin').set(auth(await ctx.userToken(KHALED)))).status).toBe(401);
  });

  test('requireDriver: an approved driver passes, a passenger is refused, a suspended account is still refused', async () => {
    const ok = await get('/probe/driver', LAYLA);
    expect(ok.body).toEqual({ id: LAYLA, status: 'approved' });
    const passenger = await get('/probe/driver', KHALED);
    expect([passenger.status, passenger.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
    const suspended = await get('/probe/driver-susp', RAMI);
    expect([suspended.status, suspended.body.error.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
  });

  test('requireDriver({ allowSuspended }): a suspended driver role on an active account passes', async () => {
    await ctx.pool.query("UPDATE driver_profile SET driver_status = 'suspended' WHERE user_id = ?", [LAYLA]);
    try {
      const strict = await get('/probe/driver', LAYLA);
      expect([strict.status, strict.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
      expect((await get('/probe/driver-susp', LAYLA)).status).toBe(200);
    } finally {
      await ctx.pool.query("UPDATE driver_profile SET driver_status = 'approved' WHERE user_id = ?", [LAYLA]);
    }
  });
});

describe('login rate limit', () => {
  test('with a limit of 3, the 4th admin login from the same IP -> 429 RATE_LIMITED', async () => {
    const limited = await makeApp({ deps: { limits: { login: 3 } } });
    try {
      for (let i = 0; i < 3; i++) expect((await login(limited.app, 'super', 'Wrong@1234')).status).toBe(401);
      const res = await login(limited.app, 'super');
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });
});

describe('scripts/create-super-admin.js', () => {
  const run = (args, env = {}) => spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'create-super-admin.js'), ...args], {
    cwd: BACKEND, encoding: 'utf8', env: { ...process.env, ...env },
  });

  test('refuses while an active super admin exists', () => {
    const r = run(['--db', 'ecoride_test', '--username', 'second_super', '--full-name', 'Second'], { NEW_ADMIN_PASSWORD: 'Strong123' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/active super admin already exists/);
  });

  test('refuses a missing or weak password, and an unknown database', () => {
    const noPw = run(['--db', 'ecoride_test', '--username', 'abc', '--full-name', 'A'], { NEW_ADMIN_PASSWORD: '' });
    expect(noPw.status).toBe(1);
    const weak = run(['--db', 'ecoride_test', '--username', 'abc', '--full-name', 'A'], { NEW_ADMIN_PASSWORD: 'short' });
    expect(weak.status).toBe(1);
    const badDb = run(['--db', 'other_db', '--username', 'abc', '--full-name', 'A'], { NEW_ADMIN_PASSWORD: 'Strong123' });
    expect(badDb.status).toBe(1);
  });

  test('creates the admin when no active super admin exists, and that admin can log in', async () => {
    await ctx.pool.query("UPDATE `admin` SET is_active = 0 WHERE role = 'super_admin'");
    const r = run(['--db', 'ecoride_test', '--username', 'first_super', '--full-name', 'First Super'], { NEW_ADMIN_PASSWORD: 'Strong123' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Created super admin first_super/);
    expect(r.stdout + r.stderr).not.toMatch(/Strong123/);
    const res = await login(ctx.app, 'first_super', 'Strong123');
    expect(res.status).toBe(200);
    expect(res.body.data.admin.role).toBe('super_admin');
  });
});
