// Backend phase B10: the Super Admin's admin accounts, settings, audit log and maintenance broadcasts, and the public settings (FR04, FR05, F33, F34, F46).
const http = require('http');
const request = require('supertest');
const { io: connectClient } = require('socket.io-client');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { attachSockets } = require('../../src/sockets');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');

const SUPER = 1, SUPPORT = 2, FINANCE = 3;
const LAYLA = 1, KHALED = 4, SARA = 3;
let ctx, server, io, url, dispatch;
const clients = [];

const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.adminToken(id)}` });
const sup = () => as(SUPER);
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise(r => setTimeout(r, 10)); } return false; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const hours = h => new Date(ctx.clock.now().getTime() + h * 3600 * 1000).toISOString();

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = connectClient(url, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}
const login = (username, pw) => api().post('/api/v1/admin/auth/login').send({ username, password: pw });

beforeAll(async () => {
  ctx = await makeApp();
  server = http.createServer(ctx.app);
  io = attachSockets(server, ctx.deps);
  ctx.deps.notifier.setIo(io);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => {
  for (const c of clients) c.close();
  await new Promise(r => io.close(r));
  await ctx.close();
  rebuildTestDb();
});
beforeEach(() => { ctx.push.clear(); dispatch.mockClear(); });

describe('public settings (F34)', () => {
  test('any signed-in user reads them; no token or an admin token is refused', async () => {
    const res = await api().get('/api/v1/settings/public').set({ Authorization: `Bearer ${await ctx.userToken(KHALED)}` });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ depositJod: '1.00', driverMinBalance: '5.00', matchRadiusKm: 1, ratesPerKm: { electric: '0.025', hybrid: '0.050' }, commissionPerRide: '0.10' });
    expect((await api().get('/api/v1/settings/public')).status).toBe(401);
    expect((await api().get('/api/v1/settings/public').set(await sup())).status).toBe(401);
  });
});

describe('only the Super Admin', () => {
  test('support and finance get 403 on every Super Admin route, and each refusal is audited', async () => {
    const routes = [
      ['get', '/api/v1/admin/admins'], ['post', '/api/v1/admin/admins'], ['post', '/api/v1/admin/admins/5/deactivate'],
      ['get', '/api/v1/admin/settings'], ['put', '/api/v1/admin/settings/ef_petrol'], ['get', '/api/v1/admin/audit-log'], ['post', '/api/v1/admin/broadcasts'],
    ];
    for (const admin of [SUPPORT, FINANCE]) {
      for (const [method, path] of routes) {
        const res = await api()[method](path).set(await as(admin)).send({});
        expect([path, res.status, res.body.error.code]).toEqual([path, 403, 'FORBIDDEN']);
      }
    }
    const [[row]] = await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'access_denied'");
    expect(row.n).toBe(14);
    expect((await api().get('/api/v1/admin/audit-log')).status).toBe(401);
  });
});

describe('admin accounts', () => {
  test('the list has every admin, with no password data, and pages', async () => {
    const res = await api().get('/api/v1/admin/admins').set(await sup());
    expect(res.status).toBe(200);
    expect(res.body.data.map(a => [a.id, a.username, a.role, a.isActive])).toEqual([
      [1, 'super', 'super_admin', true], [2, 'support', 'support', true], [3, 'finance', 'finance', true],
      [4, 'verification', 'verification', true], [5, 'support_old', 'support', false],
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash|token_version/i);
    const p = await api().get('/api/v1/admin/admins?pageSize=2&page=2').set(await sup());
    expect([p.body.data.map(a => a.id), p.body.meta.hasMore]).toEqual([[3, 4], true]);
  });

  test('create: 201, the new admin can log in with their role, and it is audited', async () => {
    const res = await api().post('/api/v1/admin/admins').set(await sup()).send({ fullName: 'Finance Two', username: 'finance2', password: 'Strong123', role: 'finance' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ fullName: 'Finance Two', username: 'finance2', role: 'finance', isActive: true });
    const id = res.body.data.id;
    const signIn = await login('finance2', 'Strong123');
    expect([signIn.status, signIn.body.data.admin.role]).toEqual([200, 'finance']);
    const [[row]] = await ctx.pool.query("SELECT admin_id, target_type, reason FROM audit_log WHERE action = 'create_admin' AND target_id = ?", [id]);
    expect(row).toEqual({ admin_id: SUPER, target_type: 'admin', reason: 'finance2 (finance)' });
  });

  test('a taken username -> 409; bad username, weak password or unknown role -> 422', async () => {
    const send = body => api().post('/api/v1/admin/admins').set({ Authorization: `Bearer ${superToken}` }).send({ fullName: 'X', username: 'someone', password: 'Strong123', role: 'support', ...body });
    const superToken = (await sup()).Authorization.slice(7);
    const dup = await send({ username: 'finance2' });
    expect([dup.status, dup.body.error.code]).toEqual([409, 'USERNAME_TAKEN']);
    expect((await send({ username: 'finance' })).status).toBe(409); // a seed admin
    for (const bad of [{ username: 'Upper' }, { username: 'ab' }, { password: 'short' }, { password: 'abcdefgh' }, { role: 'boss' }, { fullName: '' }]) {
      const res = await send(bad);
      expect([bad, res.status, res.body.error.code]).toEqual([bad, 422, 'VALIDATION_FAILED']);
    }
    expect((await ctx.pool.query("SELECT id FROM `admin` WHERE username = 'someone'"))[0]).toHaveLength(0);
  });

  test('deactivate: the admin is signed out at once, cannot log in, their socket closes, it is audited with the reason; there is no way back', async () => {
    const created = await api().post('/api/v1/admin/admins').set(await sup()).send({ fullName: 'Temp', username: 'temp_admin', password: 'Strong123', role: 'support' });
    const id = created.body.data.id;
    const token = (await login('temp_admin', 'Strong123')).body.data.token;
    const socket = await connect(token);
    const closed = new Promise(r => socket.on('disconnect', r));
    expect((await api().get('/api/v1/admin/me').set({ Authorization: `Bearer ${token}` })).status).toBe(200);

    const res = await api().post(`/api/v1/admin/admins/${id}/deactivate`).set(await sup()).send({ reason: 'Left the company' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id, isActive: false });
    expect((await api().get('/api/v1/admin/me').set({ Authorization: `Bearer ${token}` })).status).toBe(401);
    const again = await login('temp_admin', 'Strong123');
    expect([again.status, again.body.error.code]).toEqual([403, 'ACCOUNT_DEACTIVATED']);
    await closed;
    expect(socket.connected).toBe(false);
    expect(dispatch).toHaveBeenCalledWith([{ to: 'disconnect', adminId: id }]);
    const [[row]] = await ctx.pool.query("SELECT admin_id, reason FROM audit_log WHERE action = 'deactivate_admin' AND target_id = ?", [id]);
    expect(row).toEqual({ admin_id: SUPER, reason: 'Left the company' });

    const second = await api().post(`/api/v1/admin/admins/${id}/deactivate`).set(await sup()).send({ reason: 'again' });
    expect([second.status, second.body.error.code]).toEqual([409, 'ALREADY_INACTIVE']);
  });

  test('not yourself (409), not an unknown admin (404), and a reason is required (422)', async () => {
    const self = await api().post(`/api/v1/admin/admins/${SUPER}/deactivate`).set(await sup()).send({ reason: 'oops' });
    expect([self.status, self.body.error.code]).toEqual([409, 'CANNOT_DEACTIVATE_SELF']);
    expect((await api().post('/api/v1/admin/admins/99999/deactivate').set(await sup()).send({ reason: 'x' })).status).toBe(404);
    expect((await api().post('/api/v1/admin/admins/2/deactivate').set(await sup()).send({})).status).toBe(422);
    expect((await api().post('/api/v1/admin/admins/abc/deactivate').set(await sup()).send({ reason: 'x' })).status).toBe(422);
    expect((await ctx.pool.query('SELECT is_active FROM `admin` WHERE id = 2'))[0][0].is_active).toBe(1); // support is untouched
  });
});

describe('settings', () => {
  const put = (key, body) => sup().then(h => api().put(`/api/v1/admin/settings/${key}`).set(h).send(body));

  test('GET returns the 8 settings as stored', async () => {
    const res = await api().get('/api/v1/admin/settings').set(await sup());
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      commission_per_ride: '0.10', driver_min_balance: '5.00', ef_electric: '0.080', ef_hybrid: '0.110', ef_petrol: '0.170',
      match_radius_km: '1', rate_per_km_electric: '0.025', rate_per_km_hybrid: '0.050',
    });
  });

  test('a valid change returns the previous value and is audited with old, new and the reason', async () => {
    const res = await put('rate_per_km_electric', { value: '0.045', reason: 'Price update' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ key: 'rate_per_km_electric', value: '0.045', previous: '0.025' });
    const [[row]] = await ctx.pool.query("SELECT admin_id, target_type, reason FROM audit_log WHERE action = 'update_setting' ORDER BY id DESC LIMIT 1");
    expect(row).toEqual({ admin_id: SUPER, target_type: 'setting', reason: 'rate_per_km_electric: 0.025 -> 0.045. Price update' });
    expect((await put('match_radius_km', { value: '1.5', reason: 'Wider matching' })).status).toBe(200);
    expect((await put('rate_per_km_hybrid', { value: 0.05, reason: 'A number is fine too' })).body.data).toEqual({ key: 'rate_per_km_hybrid', value: '0.05', previous: '0.050' });
    expect((await put('commission_per_ride', { value: '0', reason: 'Free month' })).status).toBe(200); // 0 is allowed for the commission
  });

  test('invalid values, an unknown key, a missing reason and extra fields are refused and nothing changes', async () => {
    const before = (await api().get('/api/v1/admin/settings').set(await sup())).body.data;
    for (const [key, value] of [
      ['rate_per_km_electric', 'abc'], ['rate_per_km_electric', '0'], ['rate_per_km_electric', '-1'], ['rate_per_km_electric', '0.0455'], ['rate_per_km_electric', '1000'],
      ['ef_petrol', '0.000'], ['commission_per_ride', '0.123'], ['driver_min_balance', '12345'], ['match_radius_km', '0'], ['match_radius_km', '100'], ['match_radius_km', '1e3'],
    ]) {
      const res = await put(key, { value, reason: 'test' });
      expect([key, value, res.status, res.body.error.code]).toEqual([key, value, 422, 'VALIDATION_FAILED']);
      expect(res.body.error.details[0].path).toBe('value');
    }
    const unknown = await put('deposit_amount', { value: '2.00', reason: 'test' });
    expect([unknown.status, unknown.body.error.code]).toEqual([404, 'UNKNOWN_SETTING']);
    expect((await put('ef_petrol', { value: '0.2' })).status).toBe(422); // no reason
    expect((await put('ef_petrol', { value: '0.2', reason: 'x', extra: 1 })).status).toBe(422);
    expect((await api().get('/api/v1/admin/settings').set(await sup())).body.data).toEqual(before);
  });

  test('F58: every connected user hears settings:updated with the key after a change; a refused change sends nothing; admins do not get it', async () => {
    const user = await connect(await ctx.userToken(SARA));
    const admin = await connect(await ctx.adminToken(SUPER));
    const heard = [], adminHeard = [];
    user.on('settings:updated', p => heard.push(p));
    admin.on('settings:updated', p => adminHeard.push(p));
    expect((await put('ef_petrol', { value: 'abc', reason: 'bad' })).status).toBeGreaterThanOrEqual(400);
    await pause(150);
    expect(heard).toEqual([]);
    expect((await put('ef_petrol', { value: '0.180', reason: 'New factor' })).status).toBe(200);
    expect(await waitFor(() => heard.length === 1)).toBe(true);
    expect(heard[0]).toEqual({ key: 'ef_petrol' });
    expect(adminHeard).toEqual([]);
  });

  test('new rides copy the new rate; rides that already exist keep theirs; the apps see the change', async () => {
    const rideId = await rideRepo.create(ctx.pool, {
      driverId: LAYLA, start: { address: 'a', coord: [35.9, 31.95] }, end: { address: 'b', coord: [35.95, 31.97] }, routeCoords: [[35.9, 31.95], [35.95, 31.97]],
      stops: [], departureAt: new Date(Date.now() + 3 * 3600 * 1000), estDurationMin: 20, seats: 2 });
    const [[fresh]] = await ctx.pool.query('SELECT rate_per_km FROM ride WHERE id = ?', [rideId]);
    expect(fresh.rate_per_km).toBe('0.045');
    const [[seeded]] = await ctx.pool.query('SELECT rate_per_km FROM ride WHERE id = 4');
    expect(seeded.rate_per_km).toBe('0.040');
    const pub = await api().get('/api/v1/settings/public').set({ Authorization: `Bearer ${await ctx.userToken(SARA)}` });
    expect(pub.body.data).toMatchObject({ matchRadiusKm: 1.5, ratesPerKm: { electric: '0.045', hybrid: '0.050' }, commissionPerRide: '0.00' });
  });
});

describe('maintenance broadcast', () => {
  const send = (body) => sup().then(h => api().post('/api/v1/admin/broadcasts').set(h).send(body));
  const message = 'The service will be offline for about 30 minutes.';

  test('less than 24 hours ahead -> 422 and nothing is sent or audited; exactly 24 hours is allowed', async () => {
    const before = (await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'send_broadcast'"))[0][0].n;
    const tooLate = await send({ message, downtimeStartsAt: hours(23) });
    expect([tooLate.status, tooLate.body.error.code]).toEqual([422, 'BROADCAST_TOO_LATE']);
    expect((await send({ message, downtimeStartsAt: hours(23.99) })).status).toBe(422);
    expect(ctx.push.sent).toHaveLength(0);
    expect((await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'send_broadcast'"))[0][0].n).toBe(before);
    const exact = await send({ message, downtimeStartsAt: hours(24) });
    expect([exact.status, exact.body.data]).toEqual([202, { recipients: 0 }]); // nobody has a device token yet
  });

  test('every active user with a device token gets the push; banned and unverified users do not; sockets get the event; it is audited', async () => {
    for (const id of [LAYLA, SARA, KHALED, 7, 9]) await userRepo.setDeviceToken(ctx.pool, id, `device-${id}`); // 7 is banned, 9 is not verified
    const userSocket = await connect(await ctx.userToken(KHALED));
    const adminSocket = await connect((await sup()).Authorization.slice(7));
    const gotUser = [], gotAdmin = [];
    userSocket.on('notification', p => gotUser.push(p));
    adminSocket.on('notification', p => gotAdmin.push(p));

    const res = await send({ message, downtimeStartsAt: hours(25) });
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ recipients: 3 });
    expect(ctx.push.sent.map(m => m.token).sort()).toEqual(['device-1', 'device-3', 'device-4']);
    for (const m of ctx.push.sent) {
      expect(m.data).toMatchObject({ type: 'MAINTENANCE', message });
      expect(m.body).toMatch(/^Planned maintenance on .+ \(Jordan time\): The service will be offline for about 30 minutes\. · صيانة مجدولة في /);
      expect(m.title).toBe('EcoRide');
    }
    expect(await waitFor(() => gotUser.length === 1)).toBe(true);
    expect(gotUser[0]).toMatchObject({ type: 'MAINTENANCE', params: { message } });
    await pause(100);
    expect(gotAdmin).toHaveLength(0); // the announcement is for users
    const [[row]] = await ctx.pool.query("SELECT admin_id, reason FROM audit_log WHERE action = 'send_broadcast' ORDER BY id DESC LIMIT 1");
    expect(row).toEqual({ admin_id: SUPER, reason: message });
  });

  test('a device token that FCM calls invalid is cleared; the others still get the message', async () => {
    ctx.push.failNext('messaging/registration-token-not-registered');
    const res = await send({ message, downtimeStartsAt: hours(30) });
    expect(res.body.data).toEqual({ recipients: 3 });
    expect(ctx.push.sent).toHaveLength(2);
    const [[u1]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [LAYLA]);
    expect(u1.device_token).toBeNull(); // the first (lowest id) message failed
    const [[u3]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [SARA]);
    expect(u3.device_token).toBe('device-3');
  });

  test('bad input -> 422', async () => {
    for (const body of [{ downtimeStartsAt: hours(30) }, { message: '', downtimeStartsAt: hours(30) }, { message: 'x'.repeat(301), downtimeStartsAt: hours(30) },
      { message, downtimeStartsAt: 'tomorrow' }, { message, downtimeStartsAt: hours(30), extra: 1 }]) {
      expect([body, (await send(body)).status]).toEqual([body, 422]);
    }
  });
});

describe('audit log (F33)', () => {
  const get = query => sup().then(h => api().get(`/api/v1/admin/audit-log${query}`).set(h));

  test('newest first with the admin username; filters by action, admin, target and time', async () => {
    const all = await get('');
    expect(all.status).toBe(200);
    const times = all.body.data.map(r => r.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(all.body.data[0]).toMatchObject({ adminUsername: expect.any(String), action: expect.any(String), createdAt: expect.stringMatching(/Z$/) });

    const settings = await get('?action=update_setting');
    expect(settings.body.data.length).toBe(5);
    expect(settings.body.data.every(r => r.action === 'update_setting' && r.adminUsername === 'super' && r.targetType === 'setting')).toBe(true);

    const admin = await get('?targetType=admin&action=create_admin');
    expect(admin.body.data.map(r => r.reason).sort()).toEqual(['finance2 (finance)', 'temp_admin (support)']);

    const byAdmin = await get(`?adminId=${SUPPORT}&action=access_denied`);
    expect(byAdmin.body.data.length).toBe(7);
    expect((await get('?adminId=5')).body.data).toEqual([]);

    expect((await get('?from=2099-01-01T00:00:00Z')).body.data).toEqual([]);
    expect((await get('?to=2000-01-01T00:00:00Z')).body.data).toEqual([]);
    expect((await get('?from=2000-01-01T00:00:00Z&action=send_broadcast')).body.data.length).toBe(3);
  });

  test('pages, and bad filters are refused', async () => {
    const p1 = await get('?pageSize=2');
    expect([p1.body.data.length, p1.body.meta]).toEqual([2, { page: 1, pageSize: 2, hasMore: true }]);
    const p2 = await get('?pageSize=2&page=2');
    expect(p2.body.data[0].id).toBeLessThan(p1.body.data[1].id);
    for (const q of ['?adminId=abc', '?from=yesterday', '?pageSize=500', '?unknown=1']) expect([q, (await get(q)).status]).toEqual([q, 422]);
  });

  test('the log cannot be changed through the API: no update or delete routes exist', async () => {
    expect((await api().delete('/api/v1/admin/audit-log').set(await sup())).status).toBe(404);
    expect((await api().put('/api/v1/admin/audit-log/1').set(await sup()).send({})).status).toBe(404);
  });
});
