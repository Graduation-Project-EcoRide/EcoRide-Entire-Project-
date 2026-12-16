// Backend phase B25: the reports (UC-19, FR05) and the dashboard counters (UC-11, F44). The reports are checked against the seed and against the
// repositories they read from; the counters against the seed, the 4-hour target and a live admin socket.
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { attachSockets } = require('../../src/sockets');
const { createNotifier } = require('../../src/notifications/notifier');
const reportRepo = require('../../src/db/reportRepo');
const { carbonReport } = require('../../src/services/carbon');
const { rangeOf } = require('../../src/services/reportService');
const { ammanDayRange, ammanToday } = require('../../src/lib/time');

const SUPER = 1, SUPPORT = 2, FINANCE = 3, VERIFICATION = 4;
const SARA = 3, KHALED = 4, NOUR = 5;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SEASON = 'from=2026-09-01&to=2026-11-30'; // the seed's rides and commissions are all inside it
const MIN = 60 * 1000;

let ctx, server, io, url, n = 0;
const clients = [];
const api = () => request(ctx.app);
const aget = async (path, admin = FINANCE) => api().get(`/api/v1${path}`).set({ Authorization: `Bearer ${await ctx.adminToken(admin)}` });
const apost = async (path, body, admin = FINANCE) => api().post(`/api/v1${path}`).set({ Authorization: `Bearer ${await ctx.adminToken(admin)}` }).send(body);
const pause = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await pause(10); } return false; };

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = connectClient(url, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}
const collect = (socket, event) => { const got = []; socket.on(event, p => got.push(p)); return got; };
const topup = async userId => {
  const token = await ctx.userToken(userId);
  return api().post('/api/v1/wallet/topups').set({ Authorization: `Bearer ${token}` })
    .field('amount', '5.00').field('cliqReference', `B25-${Date.now()}-${++n}`).field('transferAt', new Date(ctx.clock.now().getTime() - 3600 * 1000).toISOString())
    .attach('proof', PNG, 'proof.png');
};

beforeAll(async () => {
  ctx = await makeApp();
  server = http.createServer(ctx.app);
  io = attachSockets(server, ctx.deps);
  // a notifier whose counters go out after 300 ms instead of 1 s, so the tests do not wait long
  ctx.deps.notifier = createNotifier({ pool: ctx.pool, io, pushSender: ctx.push, logger: ctx.deps.logger, clock: ctx.clock, countsDelayMs: 300 });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  for (const c of clients) c.close();
  await new Promise(r => io.close(r));
  await ctx.close();
  rebuildTestDb();
});

describe('the range', () => {
  test('a Jordan date range covers whole Jordan days: midnight to midnight, UTC+3', () => {
    const r = rangeOf({ from: '2026-10-31', to: '2026-10-31' });
    expect([r.startUtc.toISOString(), r.endUtc.toISOString()]).toEqual(['2026-10-30T21:00:00.000Z', '2026-10-31T21:00:00.000Z']);
    const wide = rangeOf({ from: '2026-09-01', to: '2026-11-30' });
    expect(wide.startUtc).toEqual(ammanDayRange('2026-09-01').startUtc);
    expect(wide.endUtc).toEqual(ammanDayRange('2026-11-30').endUtc);
    expect(() => rangeOf({ from: '2026-11-30', to: '2026-09-01' })).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
  });

  test('from after to is INVALID_RANGE, a bad or missing date is VALIDATION_FAILED, from = to is fine; the same for every report', async () => {
    for (const path of ['revenue', 'active-users', 'completed-rides', 'carbon']) {
      const bad = await aget(`/admin/reports/${path}?from=2026-11-30&to=2026-09-01`);
      expect([path, bad.status, bad.body.error.code]).toEqual([path, 422, 'INVALID_RANGE']);
      for (const q of ['from=2026-09-01', 'to=2026-09-01', 'from=2026-02-30&to=2026-03-01', 'from=yesterday&to=today', 'from=2026-09-01&to=2026-09-02&x=1', '']) {
        const res = await aget(`/admin/reports/${path}?${q}`);
        expect([path, q, res.status, res.body.error.code]).toEqual([path, q, 422, 'VALIDATION_FAILED']);
      }
      expect((await aget(`/admin/reports/${path}?from=2026-09-01&to=2026-09-01`)).status).toBe(200);
    }
  });
});

describe('revenue (Finance and Super Admin only)', () => {
  test('September to November: the five seed commissions, 0.50', async () => {
    const res = await aget(`/admin/reports/revenue?${SEASON}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ from: '2026-09-01', to: '2026-11-30', revenue: '0.50', gross: '0.50', reversed: '0.00', ridesCharged: 5, reversals: 0, noData: false });
    expect((await aget(`/admin/reports/revenue?${SEASON}`, SUPER)).status).toBe(200);
  });

  test('other admins and users are refused; no token is 401', async () => {
    for (const admin of [SUPPORT, VERIFICATION]) {
      const res = await aget(`/admin/reports/revenue?${SEASON}`, admin);
      expect([admin, res.status, res.body.error.code]).toEqual([admin, 403, 'FORBIDDEN']);
    }
    expect((await api().get(`/api/v1/admin/reports/revenue?${SEASON}`)).status).toBe(401);
    expect((await api().get(`/api/v1/admin/reports/revenue?${SEASON}`).set({ Authorization: `Bearer ${await ctx.userToken(SARA)}` })).status).toBe(401);
  });

  test('one day, an empty range (noData), and the day a commission was charged', async () => {
    const day = await aget('/admin/reports/revenue?from=2026-10-12&to=2026-10-12');
    expect(day.body.data).toMatchObject({ revenue: '0.10', ridesCharged: 1, noData: false });
    const empty = await aget('/admin/reports/revenue?from=2026-10-13&to=2026-10-19');
    expect(empty.body.data).toEqual({ from: '2026-10-13', to: '2026-10-19', revenue: '0.00', gross: '0.00', reversed: '0.00', ridesCharged: 0, reversals: 0, noData: true });
    expect((await aget('/admin/reports/revenue?from=2025-01-01&to=2025-12-31')).body.data.noData).toBe(true);
  });
});

describe('completed rides, carbon and active users (every admin)', () => {
  test('completed rides: 5 in the season, 1 electric and 4 hybrid; every admin may read it; 2025 has none', async () => {
    for (const admin of [SUPER, SUPPORT, FINANCE, VERIFICATION]) {
      const res = await aget(`/admin/reports/completed-rides?${SEASON}`, admin);
      expect([admin, res.status]).toEqual([admin, 200]);
      expect(res.body.data).toEqual({ from: '2026-09-01', to: '2026-11-30', total: 5, byVehicleType: { electric: 1, hybrid: 4 }, noData: false });
    }
    const none = await aget('/admin/reports/completed-rides?from=2025-01-01&to=2025-12-31');
    expect(none.body.data).toEqual({ from: '2025-01-01', to: '2025-12-31', total: 0, byVehicleType: { electric: 0, hybrid: 0 }, noData: true });
    expect((await api().get(`/api/v1/admin/reports/completed-rides?${SEASON}`)).status).toBe(401);
  });

  test('carbon: the totals are the carbon report of the same range, the factors are the ones in force, the FR21 ride avoided 10.0747 kg', async () => {
    const { startUtc, endUtc } = rangeOf({ from: '2026-09-01', to: '2026-11-30' });
    const expected = await carbonReport(ctx.pool, startUtc, endUtc);
    const res = await aget(`/admin/reports/carbon?${SEASON}`, SUPPORT);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.totals).toEqual(expected.totals);
    expect(d.totals.rides).toBe(5);
    expect(d.rides).toEqual(expected.rides);
    expect(d.noData).toBe(false);
    expect(d.factors).toEqual({ ef_petrol: expect.stringMatching(/^\d+\.\d+$/), ef_hybrid: expect.any(String), ef_electric: expect.any(String) });
    const fr21 = d.rides.find(r => r.rideId === 1);
    expect(fr21.avoidedKg).toBeCloseTo(10.0747, 6);
    expect(fr21.personKm).toBeGreaterThan(fr21.actualKm); // the driver's km plus the passengers'
    expect(d.totals.avoidedKg).toBeGreaterThan(0);

    const none = (await aget('/admin/reports/carbon?from=2025-01-01&to=2025-12-31')).body.data;
    expect(none).toMatchObject({ noData: true, rides: [], totals: { rides: 0, avoidedKg: 0, co2PerPersonKm: 0, percentBelowPetrol: 0 } });
  });

  test('carbon: the factors are read when the report runs; the list is cut at 100 rides but the totals count them all', async () => {
    await ctx.pool.query("UPDATE setting SET setting_value = '0.250' WHERE setting_key = 'ef_petrol'");
    expect((await aget(`/admin/reports/carbon?${SEASON}`)).body.data.factors.ef_petrol).toBe('0.250');
    await ctx.pool.query("UPDATE setting SET setting_value = '0.192' WHERE setting_key = 'ef_petrol'"); // back to what it was (checked by the seed test above)

    const many = Array.from({ length: 150 }, (_, i) => ({ rideId: 1000 + i, vehicleType: 'electric', actualKm: '10.00', passengerKm: '10.00' }));
    const spy = jest.spyOn(reportRepo, 'carbonInputs').mockResolvedValueOnce(many);
    const res = await aget(`/admin/reports/carbon?${SEASON}`);
    spy.mockRestore();
    expect(res.body.data.rides).toHaveLength(100);
    expect(res.body.data.rides[0].rideId).toBe(1000);
    expect(res.body.data.totals.rides).toBe(150);
    expect(res.body.data.totals.actualKm).toBe(1500);
  });

  test('active users: the same number as the repository for the end of the range; its 12-month window is shown; 2025 has none', async () => {
    const { endUtc } = rangeOf({ from: '2026-09-01', to: '2026-11-30' });
    const expected = await reportRepo.activeUsers(ctx.pool, endUtc);
    expect(expected).toBeGreaterThan(0);
    for (const admin of [SUPER, SUPPORT, FINANCE, VERIFICATION]) {
      const res = await aget(`/admin/reports/active-users?${SEASON}`, admin);
      expect([admin, res.status]).toEqual([admin, 200]);
      expect(res.body.data).toEqual({ from: '2026-09-01', to: '2026-11-30', windowStart: '2025-11-30T21:00:00.000Z', windowEnd: '2026-11-30T21:00:00.000Z', activeUsers: expected, noData: false });
    }
    const none = await aget('/admin/reports/active-users?from=2025-01-01&to=2025-12-31');
    expect(none.body.data).toMatchObject({ activeUsers: 0, noData: true, windowEnd: '2025-12-31T21:00:00.000Z' });
  });
});

describe('the dashboard counters', () => {
  test('the seed: 2 drivers to verify, 1 top-up (past the target), 1 withdrawal, 4 open tickets of which 1 SOS and 1 dispute; every admin may read it', async () => {
    for (const admin of [SUPER, SUPPORT, FINANCE, VERIFICATION]) {
      const res = await aget('/admin/dashboard/counts', admin);
      expect([admin, res.status]).toEqual([admin, 200]);
      expect(res.body.data).toEqual({ pendingVerificationItems: 2, pendingTopups: 1, overdueTopups: 1, pendingWithdrawals: 1, openTickets: 4, openSos: 1, openDisputes: 1 });
    }
    expect((await api().get('/api/v1/admin/dashboard/counts')).status).toBe(401);
    expect((await api().get('/api/v1/admin/dashboard/counts').set({ Authorization: `Bearer ${await ctx.userToken(SARA)}` })).status).toBe(401);
  });

  test('a top-up is overdue after 4 hours: the counter and the Finance queue agree at the same moment', async () => {
    const [[t]] = await ctx.pool.query("SELECT created_at FROM wallet_transaction WHERE type = 'topup' AND status = 'pending'");
    const created = new Date(t.created_at).getTime();
    const start = ctx.clock.now();
    try {
      for (const [age, overdue] of [[60 * MIN, 0], [240 * MIN, 0], [240 * MIN + 59 * 1000, 0], [241 * MIN, 1], [10 * 60 * MIN, 1]]) {
        ctx.clock.set(new Date(created + age));
        const counted = (await aget('/admin/dashboard/counts')).body.data.overdueTopups;
        const queue = (await aget('/admin/finance/topups')).body.data;
        expect([age / MIN, counted]).toEqual([age / MIN, overdue]);
        expect(queue.filter(q => q.overdue).length).toBe(overdue);
      }
    } finally { ctx.clock.set(start); }
  });

  test('the counters follow the data: a new ticket, an SOS and a dispute are counted; resolved and merged ones are not', async () => {
    const before = (await aget('/admin/dashboard/counts')).body.data;
    const ids = [];
    for (const [category, priority] of [['ride_dispute', 'normal'], ['sos', 'high'], ['cash_dispute', 'normal'], ['no_show_dispute', 'normal']]) {
      const [r] = await ctx.pool.query('INSERT INTO support_ticket (user_id, category, priority, description, status) VALUES (3, ?, ?, ?, ?)', [category, priority, 'x', 'open']);
      ids.push(r.insertId);
    }
    expect((await aget('/admin/dashboard/counts')).body.data).toMatchObject({ openTickets: before.openTickets + 4, openSos: before.openSos + 1, openDisputes: before.openDisputes + 2 });
    await ctx.pool.query("UPDATE support_ticket SET status = 'on_hold' WHERE id = ?", [ids[2]]);
    await ctx.pool.query("UPDATE support_ticket SET status = 'resolved', resolved_by = 2, resolution = 'ok' WHERE id = ?", [ids[1]]);
    await ctx.pool.query("UPDATE support_ticket SET status = 'merged', merged_into_id = ? WHERE id = ?", [ids[0], ids[3]]);
    expect((await aget('/admin/dashboard/counts')).body.data).toMatchObject({ openTickets: before.openTickets + 2, openSos: before.openSos, openDisputes: before.openDisputes + 1 }); // on_hold still counts
    await ctx.pool.query('DELETE FROM support_ticket WHERE id IN (?)', [ids.filter((_, i) => i !== 0 && i !== 3)]); // the merged one points at ids[0]: remove it first
    await ctx.pool.query('DELETE FROM support_ticket WHERE id = ?', [ids[3]]);
    await ctx.pool.query('DELETE FROM support_ticket WHERE id = ?', [ids[0]]);
    expect((await aget('/admin/dashboard/counts')).body.data.openTickets).toBe(before.openTickets);
  });
});

describe('admin:counts over the socket', () => {
  test('a top-up pushes the new counters to every admin and to no user; a burst of changes gives one event', async () => {
    const finance = await connect(await ctx.adminToken(FINANCE));
    const verification = await connect(await ctx.adminToken(VERIFICATION));
    const userSocket = await connect(await ctx.userToken(SARA));
    const forFinance = collect(finance, 'admin:counts'), forVerification = collect(verification, 'admin:counts'), forUser = collect(userSocket, 'admin:counts');
    const before = (await aget('/admin/dashboard/counts')).body.data;

    for (const user of [SARA, KHALED, NOUR]) expect((await topup(user)).status).toBe(201); // a burst
    expect(await waitFor(() => forFinance.length >= 1 && forVerification.length >= 1)).toBe(true);
    await pause(700); // longer than the 300 ms window: nothing else may follow
    expect(forFinance).toHaveLength(1);
    expect(forVerification).toHaveLength(1);
    expect(forFinance[0]).toEqual({ ...before, pendingTopups: before.pendingTopups + 3, overdueTopups: before.overdueTopups });
    expect(forFinance[0]).toEqual((await aget('/admin/dashboard/counts')).body.data);
    expect(forUser).toEqual([]);
  });

  test('an admin\'s decision pushes the counters too: rejecting a top-up lowers pendingTopups, approving lowers it again', async () => {
    const finance = await connect(await ctx.adminToken(FINANCE));
    const events = collect(finance, 'admin:counts');
    const before = (await aget('/admin/dashboard/counts')).body.data;
    const [pending] = (await aget('/admin/finance/topups')).body.data;

    expect((await apost(`/admin/finance/topups/${pending.id}/reject`, { reasonCode: 'PROOF_UNCLEAR' })).status).toBe(200);
    expect(await waitFor(() => events.length >= 1)).toBe(true);
    expect(events.at(-1).pendingTopups).toBe(before.pendingTopups - 1);

    const next = (await aget('/admin/finance/topups')).body.data[0];
    expect((await apost(`/admin/finance/topups/${next.id}/approve`, {})).status).toBe(200);
    expect(await waitFor(() => events.length >= 2)).toBe(true);
    expect(events.at(-1).pendingTopups).toBe(before.pendingTopups - 2);
    await checksClean(ctx.pool, expect);
  });

  test('a driver application decision and a ticket decision push the counters; the date helper agrees with the clock', async () => {
    const support = await connect(await ctx.adminToken(SUPPORT));
    const events = collect(support, 'admin:counts');
    const before = (await aget('/admin/dashboard/counts')).body.data;
    expect((await apost('/admin/support/tickets/4/resolve', { resolution: 'Checked: the fare was charged at the right time' }, SUPPORT)).status).toBe(200);
    expect(await waitFor(() => events.length >= 1)).toBe(true);
    expect(events.at(-1).openTickets).toBe(before.openTickets - 1);

    const verificationAdmin = await connect(await ctx.adminToken(VERIFICATION));
    const verEvents = collect(verificationAdmin, 'admin:counts');
    const item = (await aget('/admin/verification/items', VERIFICATION)).body.data[0];
    const rejected = await apost(`/admin/verification/items/${item.driverId}/reject`, { reasonCode: 'DOCUMENT_UNREADABLE' }, VERIFICATION);
    expect(rejected.status).toBe(200);
    expect(await waitFor(() => verEvents.length >= 1)).toBe(true);
    expect(verEvents.at(-1).pendingVerificationItems).toBe(before.pendingVerificationItems - 1);
    expect(ammanToday(ctx.clock.now())).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('corrections count in the period where they were made', () => {
  test('reversing a commission today changes today\'s revenue, not the earlier season', async () => {
    const today = ammanToday(ctx.clock.now());
    const reversal = await apost('/admin/finance/transactions/12/reverse', { reason: 'The ride was free of charge' });
    expect(reversal.status).toBe(201);
    const season = (await aget(`/admin/reports/revenue?${SEASON}`)).body.data;
    expect(season).toMatchObject({ revenue: '0.50', reversed: '0.00', reversals: 0 }); // the earlier period is not rewritten
    const now = (await aget(`/admin/reports/revenue?from=2026-09-01&to=${today}`)).body.data;
    expect(now).toMatchObject({ gross: '0.50', reversed: '0.10', revenue: '0.40', ridesCharged: 5, reversals: 1, noData: false });
    const onlyToday = (await aget(`/admin/reports/revenue?from=${today}&to=${today}`)).body.data;
    expect(onlyToday).toMatchObject({ revenue: '-0.10', gross: '0.00', reversed: '0.10', ridesCharged: 0, reversals: 1, noData: false });
    await checksClean(ctx.pool, expect);
  });
});
