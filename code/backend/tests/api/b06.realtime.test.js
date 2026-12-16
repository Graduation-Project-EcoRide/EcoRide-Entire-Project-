// Backend phase B6: the Socket.io server (JWT auth, rooms), the notifier (socket events, bilingual FCM push, retries), the catalog.
// Real http server and real socket.io-client connections; the push sender is the approved fake (F16).
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { attachSockets } = require('../../src/sockets');
const EVENTS = require('../../src/sockets/events');
const { createNotifier } = require('../../src/notifications/notifier');
const { TYPES, render } = require('../../src/notifications/catalog');
const { createFcmSender } = require('../../src/integrations/push/fcm');
const userRepo = require('../../src/db/userRepo');
const adminRepo = require('../../src/db/adminRepo');

const LAYLA = 1, SARA = 3, KHALED = 4;
const SUPPORT = 2, FINANCE = 3;
let ctx, server, io, url, notifier, logs;
const clients = [];

const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 10)); }
  return false;
};
const pause = ms => new Promise(r => setTimeout(r, ms));

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = connectClient(url, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', err => reject(err));
  });
}
const collect = (socket, event) => { const got = []; socket.on(event, p => got.push(p)); return got; };
const emitAck = (socket, event, payload) => new Promise(resolve => socket.emit(event, payload, resolve));

beforeAll(async () => {
  ctx = await makeApp();
  server = http.createServer(ctx.app);
  io = attachSockets(server, ctx.deps);
  ctx.deps.notifier.setIo(io);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  logs = { info() {}, debug() {}, warn: jest.fn(), error: jest.fn() };
  notifier = createNotifier({ pool: ctx.pool, io, pushSender: ctx.push, logger: logs, retryDelays: [0, 0, 0] });
});
afterAll(async () => {
  for (const c of clients) c.close();
  await new Promise(r => io.close(r));
  await ctx.close();
  rebuildTestDb();
});
beforeEach(async () => {
  ctx.push.clear();
  logs.warn.mockClear(); logs.error.mockClear();
  await userRepo.setDeviceToken(ctx.pool, KHALED, null);
});

describe('connecting', () => {
  test('no token, a garbage token or a revoked token -> connect_error UNAUTHENTICATED', async () => {
    await expect(connect(undefined)).rejects.toThrow('UNAUTHENTICATED');
    await expect(connect('not-a-jwt')).rejects.toThrow('UNAUTHENTICATED');
    const old = await ctx.userToken(SARA);
    await userRepo.bumpTokenVersion(ctx.pool, SARA);
    await expect(connect(old)).rejects.toThrow('UNAUTHENTICATED');
    await expect(connect(await ctx.userToken(SARA))).resolves.toBeDefined(); // a fresh one works
  });

  test('a suspended account cannot connect; a user and an admin token both can', async () => {
    await expect(connect(await ctx.userToken(6))).rejects.toThrow('UNAUTHENTICATED');
    const user = await connect(await ctx.userToken(KHALED));
    const admin = await connect(await ctx.adminToken(SUPPORT));
    expect(user.connected && admin.connected).toBe(true);
  });
});

describe('notifications to a user', () => {
  test('the user gets the socket event `notification`', async () => {
    const s = await connect(await ctx.userToken(KHALED));
    const got = collect(s, EVENTS.NOTIFICATION);
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: { bookingId: 5 } }]);
    expect(await waitFor(() => got.length === 1)).toBe(true);
    expect(got[0]).toMatchObject({ type: 'TEST_NOTIFICATION', params: { bookingId: 5 } });
    expect(new Date(got[0].at).toISOString()).toBe(got[0].at);
  });

  test('another user does not get it', async () => {
    const sara = await connect(await ctx.userToken(SARA));
    const got = collect(sara, EVENTS.NOTIFICATION);
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    await pause(150);
    expect(got).toHaveLength(0);
  });

  test('with a device token the push is bilingual, titled EcoRide, and every data value is a string', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'tok-4');
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: { bookingId: 5, rideId: 4 } }]);
    expect(ctx.push.sent).toHaveLength(1);
    expect(ctx.push.sent[0]).toEqual({
      token: 'tok-4', title: 'EcoRide', body: 'Test notification · إشعار تجريبي',
      data: { type: 'TEST_NOTIFICATION', bookingId: '5', rideId: '4' },
    });
  });

  test('a user without a device token gets no push and nothing fails', async () => {
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    expect(ctx.push.attempts).toBe(0);
    expect(logs.error).not.toHaveBeenCalled();
  });

  test('FCM "not registered" clears the token in the database and is not retried', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'dead-token');
    ctx.push.failNext('messaging/registration-token-not-registered');
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    expect(ctx.push.attempts).toBe(1);
    await pause(100);
    expect(ctx.push.attempts).toBe(1);
    const [[u]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [KHALED]);
    expect(u.device_token).toBeNull();
  });

  test('a token the user registered meanwhile is not cleared by an old failure', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'new-token');
    expect(await userRepo.clearDeviceTokenIf(ctx.pool, KHALED, 'old-token')).toBe(0);
    const [[u]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [KHALED]);
    expect(u.device_token).toBe('new-token');
  });

  test('a temporary FCM error is retried 3 more times, then logged; the token is kept', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'tok-4');
    ctx.push.failNext('messaging/internal-error', 4);
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    expect(await waitFor(() => ctx.push.attempts === 4 && logs.error.mock.calls.length === 1)).toBe(true);
    expect(ctx.push.sent).toHaveLength(0);
    expect(logs.error.mock.calls[0][1]).toMatch(/after every retry/);
    const [[u]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [KHALED]);
    expect(u.device_token).toBe('tok-4');
  });

  test('a retry that succeeds delivers the push once', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'tok-4');
    ctx.push.failNext('messaging/internal-error', 2);
    await notifier.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    expect(await waitFor(() => ctx.push.sent.length === 1)).toBe(true);
    expect(ctx.push.attempts).toBe(3);
    expect(logs.error).not.toHaveBeenCalled();
  });

  test('a push that hangs is cut off by the timeout and retried', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'tok-4');
    const slowThenFast = { calls: 0, async send(m) { this.calls += 1; if (this.calls === 1) await pause(500); return m; } };
    const quick = createNotifier({ pool: ctx.pool, io, pushSender: slowThenFast, logger: logs, retryDelays: [0], sendTimeoutMs: 50 });
    await quick.dispatch([{ to: 'user', userId: KHALED, type: 'TEST_NOTIFICATION', params: {} }]);
    expect(await waitFor(() => slowThenFast.calls === 2)).toBe(true);
  });
});

describe('admin events', () => {
  test('an alert for ["finance"] reaches finance only, one for ["support"] reaches support only', async () => {
    const finance = await connect(await ctx.adminToken(FINANCE));
    const support = await connect(await ctx.adminToken(SUPPORT));
    const fGot = collect(finance, EVENTS.ADMIN_TOPUP), sGot = collect(support, EVENTS.ADMIN_TICKET);
    const fAll = collect(finance, EVENTS.ADMIN_TICKET), sAll = collect(support, EVENTS.ADMIN_TOPUP);
    await notifier.dispatch([
      { to: 'admins', roles: ['finance'], event: EVENTS.ADMIN_TOPUP, payload: { transactionId: 1 } },
      { to: 'admins', roles: ['support'], event: EVENTS.ADMIN_TICKET, payload: { ticketId: 2 } },
    ]);
    expect(await waitFor(() => fGot.length === 1 && sGot.length === 1)).toBe(true);
    await pause(100);
    expect(fGot).toEqual([{ transactionId: 1 }]);
    expect(sGot).toEqual([{ ticketId: 2 }]);
    expect(fAll).toHaveLength(0);
    expect(sAll).toHaveLength(0);
  });

  test('no roles = every admin; two roles reach both once; a user gets none of it', async () => {
    const finance = await connect(await ctx.adminToken(FINANCE));
    const support = await connect(await ctx.adminToken(SUPPORT));
    const user = await connect(await ctx.userToken(KHALED));
    const f = collect(finance, EVENTS.ADMIN_COUNTS), s = collect(support, EVENTS.ADMIN_COUNTS), u = collect(user, EVENTS.ADMIN_COUNTS);
    await notifier.dispatch([{ to: 'admins', event: EVENTS.ADMIN_COUNTS, payload: { openTickets: 4 } }]);
    expect(await waitFor(() => f.length === 1 && s.length === 1)).toBe(true);
    const f2 = collect(finance, EVENTS.ADMIN_FLAG), s2 = collect(support, EVENTS.ADMIN_FLAG);
    await notifier.dispatch([{ to: 'admins', roles: ['finance', 'support'], event: EVENTS.ADMIN_FLAG, payload: { driverId: 1 } }]);
    expect(await waitFor(() => f2.length >= 1 && s2.length >= 1)).toBe(true);
    await pause(100);
    expect([f2.length, s2.length, u.length]).toEqual([1, 1, 0]);
  });
});

describe('rides and rooms', () => {
  test('ride:join: the driver and an accepted passenger may join; another user and an admin may not', async () => {
    const layla = await connect(await ctx.userToken(LAYLA));
    const khaled = await connect(await ctx.userToken(KHALED));
    const sara = await connect(await ctx.userToken(SARA));
    const admin = await connect(await ctx.adminToken(SUPPORT));
    expect(await emitAck(layla, EVENTS.RIDE_JOIN, { rideId: 4 })).toEqual({ ok: true });
    expect(await emitAck(khaled, EVENTS.RIDE_JOIN, { rideId: 4 })).toEqual({ ok: true }); // booking 5 is accepted
    expect(await emitAck(sara, EVENTS.RIDE_JOIN, { rideId: 4 })).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await emitAck(admin, EVENTS.RIDE_JOIN, { rideId: 4 })).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await emitAck(layla, EVENTS.RIDE_JOIN, { rideId: 99999 })).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await emitAck(layla, EVENTS.RIDE_JOIN, { rideId: 'abc' })).toEqual({ ok: false, error: 'VALIDATION_FAILED' });
    expect(await emitAck(layla, EVENTS.RIDE_JOIN, undefined)).toEqual({ ok: false, error: 'VALIDATION_FAILED' });
  });

  test('a pending passenger (booking 6 on ride 4) may not join', async () => {
    const nour = await connect(await ctx.userToken(5));
    expect(await emitAck(nour, EVENTS.RIDE_JOIN, { rideId: 4 })).toEqual({ ok: false, error: 'FORBIDDEN' });
  });

  test('an event to a ride room reaches the members only; ride:leave stops it', async () => {
    const layla = await connect(await ctx.userToken(LAYLA));
    const khaled = await connect(await ctx.userToken(KHALED));
    const outsider = await connect(await ctx.userToken(SARA));
    await emitAck(layla, EVENTS.RIDE_JOIN, { rideId: 4 });
    await emitAck(khaled, EVENTS.RIDE_JOIN, { rideId: 4 });
    const l = collect(layla, EVENTS.RIDE_UPDATED), k = collect(khaled, EVENTS.RIDE_UPDATED), o = collect(outsider, EVENTS.RIDE_UPDATED);
    await notifier.dispatch([{ to: 'room', room: 'ride:4', event: EVENTS.RIDE_UPDATED, payload: { rideId: 4, status: 'available', seatsAvailable: 1 } }]);
    expect(await waitFor(() => l.length === 1 && k.length === 1)).toBe(true);
    await pause(100);
    expect(o).toHaveLength(0);
    expect(await emitAck(khaled, EVENTS.RIDE_LEAVE, { rideId: 4 })).toEqual({ ok: true });
    await notifier.dispatch([{ to: 'room', room: 'ride:4', event: EVENTS.RIDE_UPDATED, payload: { rideId: 4 } }]);
    expect(await waitFor(() => l.length === 2)).toBe(true);
    await pause(100);
    expect(k).toHaveLength(1);
  });
});

describe('disconnecting revoked sessions', () => {
  const closed = socket => new Promise(r => { if (socket.disconnected) r(); else socket.on('disconnect', r); });

  test('dispatch({ to: "disconnect", userId }) closes that user\'s sockets only', async () => {
    const khaled = await connect(await ctx.userToken(KHALED));
    const sara = await connect(await ctx.userToken(SARA));
    await notifier.dispatch([{ to: 'disconnect', userId: KHALED }]);
    await closed(khaled);
    await pause(100);
    expect(khaled.connected).toBe(false);
    expect(sara.connected).toBe(true);
  });

  test('POST /auth/logout-all closes the user\'s live socket', async () => {
    const token = await ctx.userToken(KHALED);
    const socket = await connect(token);
    const res = await request(ctx.app).post('/api/v1/auth/logout-all').set({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(204);
    await closed(socket);
    expect(socket.connected).toBe(false);
  });

  test('an admin\'s logout-all and a password change close that admin\'s sockets', async () => {
    const token = await ctx.adminToken(FINANCE);
    const socket = await connect(token);
    expect((await request(ctx.app).post('/api/v1/admin/auth/logout-all').set({ Authorization: `Bearer ${token}` })).status).toBe(204);
    await closed(socket);

    const fresh = await ctx.adminToken(FINANCE);
    const second = await connect(fresh);
    const res = await request(ctx.app).post('/api/v1/admin/me/password').set({ Authorization: `Bearer ${fresh}` }).send({ currentPassword: 'Test@1234', newPassword: 'NewPass123' });
    expect(res.status).toBe(200);
    await closed(second);
    expect(second.connected).toBe(false);
    expect(await adminRepo.findById(ctx.pool, FINANCE)).toBeTruthy();
  });
});

describe('catalog', () => {
  test('every type has English and Arabic text, and rendering leaves no placeholders', () => {
    const anyParam = new Proxy({}, { get: () => 'X' });
    expect(Object.keys(TYPES).length).toBeGreaterThan(0);
    for (const [type, t] of Object.entries(TYPES)) {
      expect({ type, en: typeof t.en, ar: typeof t.ar }).toEqual({ type, en: 'function', ar: 'function' });
      const { title, body } = render(type, anyParam);
      expect(title).toBe('EcoRide');
      expect(body).not.toMatch(/undefined|\{|\}/);
      if (!t.single) expect(body).toMatch(/ · /);
      expect(/[\u0600-\u06FF]/.test(body)).toBe(!t.single); // Arabic letters are present in bilingual bodies
    }
  });

  test('render turns params into string data and rejects an unknown type', () => {
    expect(render('TEST_NOTIFICATION', { a: 1, b: true, c: null, d: undefined }).data).toEqual({ type: 'TEST_NOTIFICATION', a: '1', b: 'true' });
    expect(() => render('NOPE')).toThrow(RangeError);
  });
});

describe('FCM sender', () => {
  test('a missing key file gives a clear error instead of a crash later', () => {
    expect(() => createFcmSender({ serviceAccountPath: null })).toThrow(/FIREBASE_SERVICE_ACCOUNT_PATH/);
    expect(() => createFcmSender({ serviceAccountPath: 'C:\\nope\\missing.json' })).toThrow(/not found/);
  });
});
