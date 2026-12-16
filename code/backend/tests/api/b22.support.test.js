// Backend phase B22: support requests and SOS, user side (UC-08, UC-25, FR22, FR26, F32). Real server and sockets (the Support admin listens); the clock is the fake one.
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { attachSockets } = require('../../src/sockets');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5;
const SUPPORT = 2;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SEC = 1000, HOUR = 3600 * SEC;

let ctx, server, io, url, dispatch, supportSocket, tickets, sosEvents;
const clients = [];
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const get = async (id, path) => api().get(`/api/v1${path}`).set(await as(id));
const post = async (id, path, body) => api().post(`/api/v1${path}`).set(await as(id)).send(body);
const ticket = (id, body) => post(id, '/support/tickets', body);
const sos = (id, body) => post(id, '/support/sos', body);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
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

beforeAll(async () => {
  ctx = await makeApp();
  server = http.createServer(ctx.app);
  io = attachSockets(server, ctx.deps);
  ctx.deps.notifier.setIo(io);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
  supportSocket = await connect(await ctx.adminToken(SUPPORT));
  tickets = collect(supportSocket, 'admin:ticket');
  sosEvents = collect(supportSocket, 'admin:sos');
});
afterAll(async () => {
  for (const c of clients) c.close();
  await new Promise(r => io.close(r));
  await ctx.close();
  rebuildTestDb();
});
beforeEach(() => dispatch.mockClear());

describe('reading my requests', () => {
  test("Khaled's list has the seed tickets 6 and 2, newest first; a ticket shows its merge", async () => {
    const res = await get(KHALED, '/support/tickets/mine');
    expect(res.status).toBe(200);
    expect(res.body.data.map(t => t.id)).toEqual([6, 2]);
    expect(res.body.data[1]).toEqual({ id: 2, category: 'cash_dispute', priority: 'normal', status: 'open', createdAt: '2026-11-16T10:20:00.000Z', resolution: null });
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, hasMore: false });

    const merged = await get(KHALED, '/support/tickets/6');
    expect(merged.body.data).toMatchObject({ id: 6, status: 'merged', mergedIntoId: 2, bookingId: 14, rideId: 8, hasEvidence: false });
    expect(merged.body.data.description).toMatch(/cash dispute/);
    expect((await get(KHALED, '/support/tickets/mine?pageSize=1')).body.meta.hasMore).toBe(true);
    expect((await get(KHALED, '/support/tickets/mine?pageSize=0')).status).toBe(422);
  });

  test("somebody else's ticket and an unknown one are 404; a resolved ticket shows its resolution", async () => {
    expect((await get(KHALED, '/support/tickets/5')).status).toBe(404); // Lina's
    expect((await get(KHALED, '/support/tickets/99999')).status).toBe(404);
    expect((await api().get('/api/v1/support/tickets/6')).status).toBe(401);
    const mine = await ticket(SARA, { category: 'payment_issue', description: 'Please check my last fare' });
    await ctx.pool.query("UPDATE support_ticket SET status = 'resolved', resolved_by = 2, resolution = 'The fare was corrected.' WHERE id = ?", [mine.body.data.id]);
    expect((await get(SARA, `/support/tickets/${mine.body.data.id}`)).body.data).toMatchObject({ status: 'resolved', resolution: 'The fare was corrected.' });
    expect((await get(9, '/support/tickets/5')).body.error.code).toBe('ACCOUNT_NOT_VERIFIED'); // the seed owner is not verified, so cannot sign in at all
  });
});

describe('sending a request', () => {
  test('a request without a booking: 201 with the reference number, the user is told, Support gets admin:ticket', async () => {
    const res = await ticket(SARA, { category: 'account_problem', description: '  My photo does not upload  ' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ category: 'account_problem', priority: 'normal', status: 'open' });
    const id = res.body.data.id;
    expect(await row('support_ticket', id)).toMatchObject({ user_id: SARA, ride_id: null, booking_id: null, description: 'My photo does not upload', evidence_path: null });
    expect(sent()).toContainEqual({ to: 'user', userId: SARA, type: 'TICKET_RECEIVED', params: { ticketId: id } });
    expect(await waitFor(() => tickets.some(t => t.ticketId === id))).toBe(true);
    expect(tickets.find(t => t.ticketId === id)).toEqual({ ticketId: id, category: 'account_problem', priority: 'normal' });
    expect((await get(SARA, `/support/tickets/${id}`)).body.data).toMatchObject({ id, description: 'My photo does not upload', status: 'open' });
  });

  test('an empty or missing description, an unknown category and a too long text are 422', async () => {
    for (const description of ['', '   ', undefined, 'x'.repeat(5001)]) {
      const res = await ticket(SARA, { category: 'payment_issue', description });
      expect([description && description.length, res.status, res.body.error.code]).toEqual([description && description.length, 422, 'VALIDATION_FAILED']);
    }
    for (const category of ['sos', 'system_review', 'other', undefined]) expect((await ticket(SARA, { category, description: 'x' })).status).toBe(422);
    expect((await ticket(SARA, { category: 'payment_issue', description: 'x'.repeat(5000) })).status).toBe(201);
  });

  test('an evidence file is stored in private storage; a file of the wrong type is refused', async () => {
    const res = await api().post('/api/v1/support/tickets').set(await as(SARA))
      .field('category', 'ride_dispute').field('description', 'The driver took another road').field('bookingId', '4')
      .attach('evidence', PNG, 'photo.png');
    expect(res.status).toBe(201);
    const stored = await row('support_ticket', res.body.data.id);
    expect(stored).toMatchObject({ ride_id: 3, booking_id: 4 }); // the ride is filled from the booking
    expect(stored.evidence_path).toMatch(new RegExp(`^evidence/${SARA}/[0-9a-f-]+\\.png$`));
    expect(await ctx.deps.files.exists(stored.evidence_path)).toBe(true);
    expect((await get(SARA, `/support/tickets/${res.body.data.id}`)).body.data.hasEvidence).toBe(true);

    const bad = await api().post('/api/v1/support/tickets').set(await as(SARA))
      .field('category', 'payment_issue').field('description', 'x').attach('evidence', Buffer.from('just text'), 'note.png');
    expect([bad.status, bad.body.error.code]).toEqual([415, 'UNSUPPORTED_FILE_TYPE']);
  });

  test('only the user\'s own bookings and rides can be attached', async () => {
    expect((await ticket(SARA, { category: 'ride_dispute', description: 'x', bookingId: 5 })).status).toBe(404); // Khaled's booking
    expect((await ticket(SARA, { category: 'ride_dispute', description: 'x', bookingId: 99999 })).status).toBe(404);
    expect((await ticket(SARA, { category: 'ride_dispute', description: 'x', rideId: 4 })).status).toBe(404); // Sara has no booking on R4
    expect((await ticket(KHALED, { category: 'ride_dispute', description: 'x', rideId: 4, bookingId: 5 })).status).toBe(201);
    const mismatch = await ticket(KHALED, { category: 'ride_dispute', description: 'x', rideId: 3, bookingId: 5 });
    expect([mismatch.status, mismatch.body.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    expect((await ticket(LAYLA, { category: 'ride_dispute', description: 'x', bookingId: 5 })).status).toBe(201); // the ride's driver
    expect((await ticket(LAYLA, { category: 'ride_dispute', description: 'x', rideId: 4 })).status).toBe(201);
    expect((await ticket(KHALED, { category: 'payment_issue', description: 'x', rideId: 4 })).status).toBe(201); // a passenger of that ride
  });

  test('cash and no-show disputes need a booking', async () => {
    for (const category of ['cash_dispute', 'no_show_dispute']) {
      const res = await ticket(SARA, { category, description: 'x' });
      expect([category, res.status, res.body.error.code]).toEqual([category, 422, 'BOOKING_REQUIRED']);
    }
    expect((await ticket(KHALED, { category: 'cash_dispute', description: 'The driver says I did not pay', bookingId: 14 })).status).toBe(201);
  });

  test('no-show dispute: Nour disputes booking 13; it must be a no-show and within 48 hours of it', async () => {
    const [[forfeit]] = await ctx.pool.query("SELECT MIN(created_at) AS at FROM wallet_transaction WHERE booking_id = 13 AND type = 'deposit_forfeit'");
    const [[b13]] = await ctx.pool.query('SELECT arrived_at FROM booking WHERE id = 13');
    const noShowAt = new Date(forfeit.at || new Date(b13.arrived_at).getTime() + 10 * 60 * SEC);
    const start = ctx.clock.now();
    try {
      const ok = await ticket(NOUR, { category: 'no_show_dispute', description: 'I was there on time', bookingId: 13 });
      expect(ok.status).toBe(201);
      expect(await row('support_ticket', ok.body.data.id)).toMatchObject({ category: 'no_show_dispute', booking_id: 13, ride_id: 3, user_id: NOUR });

      ctx.clock.set(new Date(noShowAt.getTime() + 48 * HOUR)); // exactly 48 hours: still allowed
      expect((await ticket(NOUR, { category: 'no_show_dispute', description: 'x', bookingId: 13 })).status).toBe(201);
      ctx.clock.set(new Date(noShowAt.getTime() + 48 * HOUR + SEC));
      const late = await ticket(NOUR, { category: 'no_show_dispute', description: 'x', bookingId: 13 });
      expect([late.status, late.body.error.code]).toEqual([422, 'NO_SHOW_DISPUTE_WINDOW_CLOSED']);
      ctx.clock.set(new Date(noShowAt.getTime() + 49 * HOUR));
      expect((await ticket(NOUR, { category: 'no_show_dispute', description: 'x', bookingId: 13 })).body.error.code).toBe('NO_SHOW_DISPUTE_WINDOW_CLOSED');
    } finally { ctx.clock.set(start); }

    const notNoShow = await ticket(SARA, { category: 'no_show_dispute', description: 'x', bookingId: 4 }); // on board, not a no-show
    expect([notNoShow.status, notNoShow.body.error.code]).toEqual([422, 'NO_SHOW_DISPUTE_WINDOW_CLOSED']);
    expect((await ticket(LAYLA, { category: 'no_show_dispute', description: 'x', bookingId: 13 })).status).toBe(404); // the driver does not dispute their own marking
    expect((await ticket(SARA, { category: 'no_show_dispute', description: 'x', bookingId: 13 })).status).toBe(404);
    await checksClean(ctx.pool, expect);
  });
});

describe('SOS', () => {
  test('Sara on booking 4 (on board) with a location: a high-priority ticket with the location, Support is alerted; again within 120 s is the same ticket', async () => {
    const first = await sos(SARA, { bookingId: 4, lng: 35.861, lat: 32.003, occurredAt: '2026-12-01T10:00:00.000Z' });
    expect(first.status).toBe(201);
    const id = first.body.data.ticketId;
    const stored = await row('support_ticket', id);
    expect(stored).toMatchObject({ category: 'sos', priority: 'high', user_id: SARA, booking_id: 4, ride_id: 3, status: 'open' });
    expect(stored.description).toBe('SOS pressed by passenger Sara Khalil at 2026-12-01T10:00:00.000Z. Booking 4 / ride 3.');
    const [[loc]] = await ctx.pool.query("SELECT ST_Longitude(location) AS lng, ST_Latitude(location) AS lat FROM support_ticket WHERE id = ?", [id]);
    expect([Number(loc.lng.toFixed(3)), Number(loc.lat.toFixed(3))]).toEqual([35.861, 32.003]);
    expect(await waitFor(() => sosEvents.some(e => e.ticketId === id))).toBe(true);
    expect(sosEvents.find(e => e.ticketId === id)).toEqual({ ticketId: id, userId: SARA, rideId: 3, bookingId: 4, location: { lng: 35.861, lat: 32.003 } });

    ctx.clock.advance(60 * SEC);
    const again = await sos(SARA, { bookingId: 4 });
    expect([again.status, again.body.data.ticketId]).toEqual([200, id]);
    ctx.clock.advance(60 * SEC); // exactly 120 s after the first: still the same emergency
    expect((await sos(SARA, { bookingId: 4 })).body.data.ticketId).toBe(id);
    await pause(100);
    expect(sosEvents.filter(e => e.ticketId === id)).toHaveLength(1); // nobody was alerted twice

    ctx.clock.advance(SEC); // 121 s
    const fresh = await sos(SARA, { bookingId: 4 });
    expect(fresh.status).toBe(201);
    expect(fresh.body.data.ticketId).toBeGreaterThan(id);
    await checksClean(ctx.pool, expect);
  });

  test('without a location the ticket still opens (UC-25 4a)', async () => {
    const res = await sos(KHALED, { bookingId: 5 }); // accepted
    expect(res.status).toBe(201);
    const [[loc]] = await ctx.pool.query('SELECT location IS NULL AS none FROM support_ticket WHERE id = ?', [res.body.data.ticketId]);
    expect(Number(loc.none)).toBe(1);
    expect(await waitFor(() => sosEvents.some(e => e.ticketId === res.body.data.ticketId))).toBe(true);
    expect(sosEvents.find(e => e.ticketId === res.body.data.ticketId).location).toBeNull();
  });

  test('the driver of a ride in progress sends the rideId; the same press twice is one ticket', async () => {
    const first = await sos(LAYLA, { rideId: 3, lng: 35.9, lat: 32.0 });
    expect(first.status).toBe(201);
    expect((await row('support_ticket', first.body.data.ticketId)).description).toMatch(/^SOS pressed by driver .+ at .+\. Booking - \/ ride 3\.$/);
    expect(await row('support_ticket', first.body.data.ticketId)).toMatchObject({ booking_id: null, ride_id: 3 });
    const again = await sos(LAYLA, { rideId: 3 });
    expect([again.status, again.body.data.ticketId]).toEqual([200, first.body.data.ticketId]);
  });

  test('SOS is only for an accepted or ongoing trip of the user', async () => {
    for (const [who, body] of [[KHALED, { rideId: 4 }], [SARA, { bookingId: 5 }], [SARA, { bookingId: 1 }], [NOUR, { bookingId: 13 }], [NOUR, { bookingId: 6 }], [LAYLA, { rideId: 4 }], [SARA, { rideId: 3 }], [SARA, { bookingId: 99999 }]]) {
      const res = await sos(who, body);
      expect([JSON.stringify(body), res.status, res.body.error.code]).toEqual([JSON.stringify(body), 422, 'SOS_NOT_AVAILABLE']);
    }
  });

  test('bad input: both ids, neither, half a location, a location outside Jordan', async () => {
    for (const body of [{ bookingId: 4, rideId: 3 }, {}, { bookingId: 4, lng: 35.9 }, { bookingId: 4, lat: 32 }, { bookingId: 'x' }, { bookingId: 4, extra: 1 }, { bookingId: 4, occurredAt: 'yesterday' }]) {
      const res = await sos(SARA, body);
      expect([JSON.stringify(body), res.status, res.body.error.code]).toEqual([JSON.stringify(body), 422, 'VALIDATION_FAILED']);
    }
    expect((await sos(SARA, { bookingId: 4, lng: 10, lat: 10 })).body.error.code).toBe('OUTSIDE_JORDAN');
    expect((await api().post('/api/v1/support/sos').send({ bookingId: 4 })).status).toBe(401);
  });

  test('two presses at the same moment: one new ticket and one answer with the same ticket', async () => {
    ctx.clock.advance(10 * 60 * SEC); // far from the earlier presses
    const headers = await as(SARA);
    const [a, b] = await Promise.all([0, 1].map(() => api().post('/api/v1/support/sos').set(headers).send({ bookingId: 4 })));
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.data.ticketId).toBe(b.body.data.ticketId);
    const [rows] = await ctx.pool.query("SELECT id FROM support_ticket WHERE user_id = ? AND category = 'sos' AND created_at >= ?", [SARA, new Date(ctx.clock.now().getTime() - 5 * SEC)]);
    expect(rows).toHaveLength(1);
    await checksClean(ctx.pool, expect);
  });
});
