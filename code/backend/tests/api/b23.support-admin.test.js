// Backend phase B23: the Support admin's tickets, cash decisions and reversals (UC-20, FR17, FR18, FR22, D11, F10). Disputed bookings are built with the
// real B18-B20 flow (sockets, drop-off, cash confirmation, report-unpaid); the seed supplies the rest.
const http = require('http');
const fs = require('fs');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { attachSockets } = require('../../src/sockets');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5;
const SUPPORT = 2, FINANCE = 3;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const PICKUP = { lng: 35.86, lat: 31.95 }, DROPOFF = { lng: 35.94, lat: 31.95 };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SEC = 1000, MIN = 60 * SEC;
const LAT_STEP = 0.0045;

let ctx, server, io, url, dispatch, n = 0;
const clients = [];
const api = () => request(ctx.app);
const userAuth = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const adminAuth = async id => ({ Authorization: `Bearer ${await ctx.adminToken(id)}` });
const upost = async (id, path, body = {}) => api().post(`/api/v1${path}`).set(await userAuth(id)).send(body);
const aget = async (path, admin = SUPPORT) => api().get(`/api/v1${path}`).set(await adminAuth(admin));
const apost = async (path, body = {}, admin = SUPPORT) => api().post(`/api/v1${path}`).set(await adminAuth(admin)).send(body);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const audits = async () => (await ctx.pool.query('SELECT admin_id, action, target_type, target_id, reason FROM audit_log ORDER BY id DESC LIMIT 10'))[0];
const ledger = async (bookingId, type) => (await ctx.pool.query('SELECT id, user_id, amount, reverses_id FROM wallet_transaction WHERE booking_id = ? AND type = ? ORDER BY id', [bookingId, type]))[0];

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = connectClient(url, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}
const emitAck = (socket, event, payload) => new Promise(resolve => socket.emit(event, payload, resolve));

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279009' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R23-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R23-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A disputed cash payment: a completed trip (real flow), the passenger confirmed the cash, the driver reported it unpaid. Returns the ids and the ticket.
async function disputedCash() {
  const driverId = await makeUser({ driver: true });
  const departure = new Date(ctx.clock.now().getTime() + 10 * MIN);
  const rideId = await rideRepo.create(ctx.pool, {
    driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: departure, estDurationMin: 18, seats: 2 });
  const passengerId = await makeUser();
  const c = await ctx.pool.getConnection();
  let bookingId;
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    bookingId = await bookingRepo.createPending(c, {
      rideId, passengerId, pickup: { address: 'p', coord: [PICKUP.lng, PICKUP.lat] }, dropoff: { address: 'd', coord: [DROPOFF.lng, DROPOFF.lat] },
      plannedKm: 5, paymentMethod: 'cash', now: new Date(ctx.clock.now().getTime() - MIN) });
    await bookingRepo.accept(c, bookingId, ctx.clock.now());
    await c.commit();
  } finally { c.release(); }
  expect((await upost(driverId, `/rides/${rideId}/start`, { backgroundLocationGranted: true })).status).toBe(200);
  const socket = await connect(await ctx.userToken(driverId));
  const fix = async step => {
    const ack = await emitAck(socket, 'location:update', { rideId, lng: 35.9, lat: 31.95 + step * LAT_STEP, accuracy: 5 });
    ctx.clock.advance(10 * SEC); // 0.50 km in 10 s is 180 km/h: fast, but a real car (the tracker ignores faster jumps)
    expect(ack.ok).toBe(true);
  };
  await fix(0);
  expect((await upost(driverId, `/bookings/${bookingId}/arrived`, PICKUP)).status).toBe(200);
  expect((await upost(driverId, `/bookings/${bookingId}/on-board`)).status).toBe(200);
  await fix(1); await fix(2);
  expect((await upost(driverId, `/bookings/${bookingId}/drop-off`)).status).toBe(200);
  expect((await upost(passengerId, `/bookings/${bookingId}/cash/confirm`)).status).toBe(200);
  const report = await upost(driverId, `/bookings/${bookingId}/cash/report-unpaid`);
  expect(report.status).toBe(200);
  return { driverId, passengerId, rideId, bookingId, ticketId: report.body.data.ticketId };
}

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
beforeEach(() => dispatch.mockClear());

describe('the queue', () => {
  test('SOS first, then the oldest; the 3-day deadline is on cash and no-show disputes; filters narrow it', async () => {
    const res = await aget('/admin/support/tickets');
    expect(res.status).toBe(200);
    expect(res.body.data.map(t => t.id)).toEqual([3, 1, 2, 4]); // 3 is the SOS; 5 is resolved and 6 merged, so not listed
    const byId = Object.fromEntries(res.body.data.map(t => [t.id, t]));
    expect(byId[3]).toMatchObject({ category: 'sos', priority: 'high', status: 'escalated', decideBy: null, user: { id: SARA } });
    expect(byId[2]).toMatchObject({ category: 'cash_dispute', decideBy: '2026-11-19T10:20:00.000Z', bookingId: 14, rideId: 8 });
    expect(byId[1].decideBy).toBeNull();
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, hasMore: false });

    expect((await aget('/admin/support/tickets?category=cash_dispute')).body.data.map(t => t.id)).toEqual([2]);
    expect((await aget('/admin/support/tickets?priority=high')).body.data.map(t => t.id)).toEqual([3]);
    expect((await aget('/admin/support/tickets?status=resolved')).body.data.map(t => t.id)).toEqual([5]);
    expect((await aget('/admin/support/tickets?status=merged')).body.data.map(t => t.id)).toEqual([6]);
    expect((await aget('/admin/support/tickets?status=on_hold&category=payment_issue')).body.data.map(t => t.id)).toEqual([4]);
    expect((await aget('/admin/support/tickets?pageSize=2')).body.meta.hasMore).toBe(true);
    expect((await aget('/admin/support/tickets?status=nope')).status).toBe(422);
  });

  test('only the Support role: Finance gets 403 (and the refusal is audited), a user token and no token are 401', async () => {
    const finance = await aget('/admin/support/tickets', FINANCE);
    expect([finance.status, finance.body.error.code]).toEqual([403, 'FORBIDDEN']);
    expect((await audits())[0]).toMatchObject({ admin_id: FINANCE, action: 'access_denied' });
    expect((await api().get('/api/v1/admin/support/tickets').set(await userAuth(SARA))).status).toBe(401);
    expect((await api().get('/api/v1/admin/support/tickets')).status).toBe(401);
    expect((await apost('/admin/support/bookings/14/cash-decision', { outcome: 'paid', reason: 'x' }, FINANCE)).status).toBe(403);
  });
});

describe('one ticket with its evidence', () => {
  test('ticket 2: the cash dispute with booking 14, no payments yet, no chat', async () => {
    const res = await aget('/admin/support/tickets/2');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.ticket).toMatchObject({ id: 2, category: 'cash_dispute', status: 'open', bookingId: 14, rideId: 8, resolution: null, mergedIntoId: null });
    expect(d.user).toMatchObject({ id: KHALED, status: 'active' });
    expect(d.user.phone).toEqual(expect.any(String));
    expect(d.booking).toMatchObject({ id: 14, paymentMethod: 'cash', paymentStatus: 'disputed', passenger: { id: KHALED } });
    expect(d.ride).toMatchObject({ id: 8, status: 'completed' });
    expect(d.payments).toEqual([]);
    expect(d.chat).toEqual([]);
    expect(d).toMatchObject({ evidenceUrl: null, location: null });
  });

  test('the SOS ticket shows its location; a ticket about booking 5 shows the chat', async () => {
    expect((await aget('/admin/support/tickets/3')).body.data.location).toEqual({ lng: 35.861, lat: 32.003 });
    const made = await upost(KHALED, '/support/tickets', { category: 'ride_dispute', description: 'The driver was late', bookingId: 5 });
    const d = (await aget(`/admin/support/tickets/${made.body.data.id}`)).body.data;
    expect(d.chat.map(m => m.body)).toEqual(['Hi, can you pick me up in front of the Abdali Mall?', 'Sure, I will be there five minutes before departure.', 'Great, thank you!']);
    expect(d.booking.id).toBe(5);
  });

  test('a no-show dispute shows how far the arrival was from the pickup point', async () => {
    const made = await upost(NOUR, '/support/tickets', { category: 'no_show_dispute', description: 'I was there on time', bookingId: 13 });
    expect(made.status).toBe(201);
    const d = (await aget(`/admin/support/tickets/${made.body.data.id}`)).body.data;
    expect(d.noShowEvidence.distanceM).toBeLessThan(150);
    expect(d.noShowEvidence.pickupPoint).toEqual({ lng: 35.845, lat: 32.017 });
    expect(d.noShowEvidence.arrivedPoint).toEqual({ lng: 35.8449, lat: 32.0169 });
    expect(d.noShowEvidence.arrivedAt).toMatch(/Z$/);
    expect(d.booking).toMatchObject({ id: 13, status: 'no_show' });
    expect(d.payments.map(p => [p.type, p.userId, p.amount])).toEqual([['deposit_forfeit', NOUR, '-1.00'], ['deposit_forfeit', LAYLA, '1.00']]);
  });

  test('the evidence file: served to Support, 404 without one, FILE_MISSING when it is gone', async () => {
    const made = await api().post('/api/v1/support/tickets').set(await userAuth(SARA))
      .field('category', 'payment_issue').field('description', 'See the screenshot').attach('evidence', PNG, 'shot.png');
    const id = made.body.data.id;
    const detail = (await aget(`/admin/support/tickets/${id}`)).body.data;
    expect(detail.evidenceUrl).toBe(`/api/v1/admin/support/tickets/${id}/evidence`);
    const file = await api().get(`/api/v1/admin/support/tickets/${id}/evidence`).set(await adminAuth(SUPPORT)).buffer(true).parse((res, cb) => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.body.equals(PNG)).toBe(true);
    expect((await api().get(`/api/v1/admin/support/tickets/${id}/evidence`)).status).toBe(401);

    expect((await aget('/admin/support/tickets/2/evidence')).status).toBe(404); // no file attached
    const { evidence_path: p } = await row('support_ticket', id);
    fs.rmSync(`${ctx.deps.uploadDir}/${p}`);
    const gone = await aget(`/admin/support/tickets/${id}/evidence`);
    expect([gone.status, gone.body.error.code]).toEqual([404, 'FILE_MISSING']);
    expect((await aget('/admin/support/tickets/99999')).status).toBe(404);
    expect((await aget('/admin/support/tickets/99999/evidence')).status).toBe(404);
  });
});

describe('deciding a disputed cash payment', () => {
  test('seed booking 14, paid: the deposit hold is released, ticket 2 is resolved, the people are told, an audit row is written', async () => {
    const before = await bal(KHALED);
    expect(before.h).toBe(3);
    const res = await apost('/admin/support/bookings/14/cash-decision', { outcome: 'paid', reason: 'Both people confirmed on the phone' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 14, paymentStatus: 'paid' });
    expect(await bal(KHALED)).toEqual({ w: before.w, h: 2 }); // a cash fare never touches the wallet; only the deposit comes back
    expect(await row('support_ticket', 2)).toMatchObject({ status: 'resolved', resolved_by: SUPPORT, resolution: 'paid: Both people confirmed on the phone' });
    expect((await row('support_ticket', 6)).status).toBe('merged'); // the duplicate is left alone
    expect((await audits())[0]).toMatchObject({ admin_id: SUPPORT, action: 'decide_cash_dispute', target_type: 'booking', target_id: 14, reason: 'paid: Both people confirmed on the phone' });
    const items = sent();
    expect(items.filter(i => i.type === 'FARE_PAID').map(i => i.userId).sort()).toEqual([KHALED, 2].sort()); // Khaled and the driver (Omar drives R8)
    expect(items).toContainEqual({ to: 'user', userId: KHALED, type: 'TICKET_RESOLVED', params: { ticketId: 2, resolution: 'paid: Both people confirmed on the phone' } });

    const again = await apost('/admin/support/bookings/14/cash-decision', { outcome: 'paid', reason: 'again' });
    expect([again.status, again.body.error.code]).toEqual([409, 'NOT_DISPUTED']);
    expect((await apost('/admin/support/bookings/1/cash-decision', { outcome: 'paid', reason: 'x' })).body.error.code).toBe('NOT_DISPUTED');
    expect((await apost('/admin/support/bookings/99999/cash-decision', { outcome: 'paid', reason: 'x' })).status).toBe(404);
    for (const body of [{ reason: 'x' }, { outcome: 'maybe', reason: 'x' }, { outcome: 'paid' }, { outcome: 'paid', reason: '' }]) {
      expect([JSON.stringify(body), (await apost('/admin/support/bookings/14/cash-decision', body)).status]).toEqual([JSON.stringify(body), 422]);
    }
    await checksClean(ctx.pool, expect);
  });

  test('a disputed booking from the real flow, defaulted: the deposit goes to the driver, the passenger is told of the debt, the ticket is resolved', async () => {
    const d = await disputedCash();
    expect((await row('booking', d.bookingId)).payment_status).toBe('disputed');
    const driverBefore = await bal(d.driverId);
    dispatch.mockClear();

    const res = await apost(`/admin/support/bookings/${d.bookingId}/cash-decision`, { outcome: 'defaulted', reason: 'The driver has a witness' });
    expect(res.status).toBe(200);
    expect(res.body.data.paymentStatus).toBe('defaulted');
    const forfeits = await ledger(d.bookingId, 'deposit_forfeit');
    expect(forfeits.map(r => [r.user_id, Number(r.amount)])).toEqual([[d.passengerId, -1], [d.driverId, 1]]);
    expect((await bal(d.driverId)).w).toBeCloseTo(driverBefore.w + 1, 2);
    expect((await bal(d.passengerId)).h).toBe(0);
    expect(await row('support_ticket', d.ticketId)).toMatchObject({ status: 'resolved', resolution: 'defaulted: The driver has a witness' });
    const items = sent();
    expect(items.find(i => i.type === 'BOOKING_DEFAULTED')).toMatchObject({ userId: d.passengerId, params: { bookingId: d.bookingId, debt: '0.00' } });
    expect(items).toContainEqual({ to: 'user', userId: d.driverId, type: 'DEPOSIT_RECEIVED', params: { bookingId: d.bookingId } });
    expect(items.some(i => i.type === 'FARE_PAID')).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('two admins deciding the same dispute at the same moment: one wins, the other gets NOT_DISPUTED, the deposit moves once', async () => {
    const d = await disputedCash();
    const [one, two] = await Promise.all([
      apost(`/admin/support/bookings/${d.bookingId}/cash-decision`, { outcome: 'paid', reason: 'first' }),
      apost(`/admin/support/bookings/${d.bookingId}/cash-decision`, { outcome: 'defaulted', reason: 'second' })]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    expect([one, two].find(r => r.status === 409).body.error.code).toBe('NOT_DISPUTED');
    const status = (await row('booking', d.bookingId)).payment_status;
    expect(['paid', 'defaulted']).toContain(status);
    expect((await ledger(d.bookingId, 'deposit_forfeit')).length).toBe(status === 'defaulted' ? 2 : 0);
    expect((await bal(d.passengerId)).h).toBe(0); // released exactly once either way
    await checksClean(ctx.pool, expect);
  });
});

describe('reversals', () => {
  test('reverse-no-show on booking 13: Nour gets the deposit back, Layla gives it up, both are told; a second time there is nothing to reverse', async () => {
    const nour = await bal(NOUR), layla = await bal(LAYLA);
    const res = await apost('/admin/support/bookings/13/reverse-no-show', { reason: 'The driver arrived at the wrong place' });
    expect(res.status).toBe(201);
    expect(res.body.data.reversalIds).toHaveLength(2);
    expect((await bal(NOUR)).w).toBeCloseTo(nour.w + 1, 2);
    expect((await bal(LAYLA)).w).toBeCloseTo(layla.w - 1, 2);
    const reversals = (await ctx.pool.query("SELECT user_id, amount, reverses_id, processed_by, note FROM wallet_transaction WHERE booking_id = 13 AND type = 'reversal' ORDER BY id"))[0];
    expect(reversals.map(r => [r.user_id, Number(r.amount), r.reverses_id, r.processed_by])).toEqual([[NOUR, 1, 32, SUPPORT], [LAYLA, -1, 33, SUPPORT]]);
    expect((await audits())[0]).toMatchObject({ action: 'reverse_no_show_forfeit', target_type: 'booking', target_id: 13, reason: 'The driver arrived at the wrong place' });
    expect(sent().filter(i => i.type === 'NO_SHOW_REVERSED').map(i => i.userId).sort()).toEqual([LAYLA, NOUR]);

    const again = await apost('/admin/support/bookings/13/reverse-no-show', { reason: 'again' });
    expect([again.status, again.body.error.code]).toEqual([409, 'NOTHING_TO_REVERSE']);
    expect((await apost('/admin/support/bookings/4/reverse-no-show', { reason: 'x' })).body.error.code).toBe('NOTHING_TO_REVERSE'); // on board, not a no-show
    expect((await apost('/admin/support/bookings/99999/reverse-no-show', { reason: 'x' })).status).toBe(404);
    expect((await apost('/admin/support/bookings/13/reverse-no-show', {})).status).toBe(422);
    await checksClean(ctx.pool, expect);
  });

  test('reverse-compensation: booking 9 (compensation not reversed yet) is done, booking 10 (already reversed) is refused', async () => {
    const omar = await bal(OMAR), sara = await bal(SARA);
    const res = await apost('/admin/support/bookings/9/reverse-compensation', { reason: 'The cancellation was not late' });
    expect(res.status).toBe(201);
    expect(res.body.data.reversalIds).toHaveLength(2);
    expect((await bal(OMAR)).w).toBeCloseTo(omar.w + 1, 2);
    expect((await bal(SARA)).w).toBeCloseTo(sara.w - 1, 2);
    expect((await audits())[0]).toMatchObject({ action: 'reverse_compensation', target_id: 9 });
    const refused = await apost('/admin/support/bookings/10/reverse-compensation', { reason: 'x' });
    expect([refused.status, refused.body.error.code]).toEqual([409, 'NOTHING_TO_REVERSE']);
    expect((await apost('/admin/support/bookings/9/reverse-compensation', { reason: 'x' })).body.error.code).toBe('NOTHING_TO_REVERSE');
    await checksClean(ctx.pool, expect);
  });

  test('refund-fare on booking 1: Sara gets 1.35 back, Layla gives it up, Sara is told', async () => {
    const sara = await bal(SARA), layla = await bal(LAYLA);
    const res = await apost('/admin/support/bookings/1/refund-fare', { reason: 'The route was wrong' });
    expect(res.status).toBe(201);
    expect(res.body.data.reversalIds).toHaveLength(2);
    expect((await bal(SARA)).w).toBeCloseTo(sara.w + 1.35, 2);
    expect((await bal(LAYLA)).w).toBeCloseTo(layla.w - 1.35, 2);
    expect(sent()).toContainEqual({ to: 'user', userId: SARA, type: 'FARE_REFUNDED', params: { bookingId: 1, rideId: 1 } });
    expect((await audits())[0]).toMatchObject({ action: 'refund_fare', target_id: 1 });
    expect((await apost('/admin/support/bookings/1/refund-fare', { reason: 'again' })).body.error.code).toBe('NOTHING_TO_REVERSE');
    expect((await apost('/admin/support/bookings/5/refund-fare', { reason: 'x' })).body.error.code).toBe('NOTHING_TO_REVERSE'); // accepted: no fare yet
    await checksClean(ctx.pool, expect);
  });
});

describe('changing tickets', () => {
  test('status: on hold and back; a closed ticket is refused; an unknown one is 404; only the three working states are allowed', async () => {
    const hold = await apost('/admin/support/tickets/1/status', { status: 'on_hold', reason: 'Waiting for the driver' });
    expect(hold.status).toBe(200);
    expect(hold.body.data).toMatchObject({ id: 1, status: 'on_hold' });
    expect(sent()).toContainEqual({ to: 'user', userId: OMAR, type: 'TICKET_UPDATED', params: { ticketId: 1 } });
    expect((await audits())[0]).toMatchObject({ action: 'set_ticket_status', target_id: 1, reason: 'on_hold: Waiting for the driver' });
    expect((await apost('/admin/support/tickets/1/status', { status: 'open', reason: 'The driver answered' })).body.data.status).toBe('open');
    expect((await apost('/admin/support/tickets/1/status', { status: 'escalated', reason: 'Needs the owner' })).body.data.status).toBe('escalated');

    const closed = await apost('/admin/support/tickets/5/status', { status: 'open', reason: 'x' });
    expect([closed.status, closed.body.error.code]).toEqual([409, 'TICKET_CLOSED']);
    expect((await apost('/admin/support/tickets/6/status', { status: 'open', reason: 'x' })).body.error.code).toBe('TICKET_CLOSED'); // merged
    expect((await apost('/admin/support/tickets/99999/status', { status: 'open', reason: 'x' })).status).toBe(404);
    for (const body of [{ status: 'resolved', reason: 'x' }, { status: 'merged', reason: 'x' }, { status: 'open' }]) expect((await apost('/admin/support/tickets/1/status', body)).status).toBe(422);
  });

  test('merge: a new ticket into ticket 2; resolved and merged tickets are closed; a missing, merged or own target is refused', async () => {
    const dup = await upost(KHALED, '/support/tickets', { category: 'cash_dispute', description: 'Sending it again', bookingId: 14 });
    dispatch.mockClear();
    const res = await apost(`/admin/support/tickets/${dup.body.data.id}/merge`, { intoTicketId: 2, reason: 'The same dispute' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: dup.body.data.id, status: 'merged', mergedIntoId: 2 });
    expect(sent()).toContainEqual({ to: 'user', userId: KHALED, type: 'TICKET_UPDATED', params: { ticketId: dup.body.data.id } });
    expect((await audits())[0]).toMatchObject({ action: 'merge_ticket', target_id: dup.body.data.id, reason: 'into #2: The same dispute' });

    const other = await upost(KHALED, '/support/tickets', { category: 'ride_dispute', description: 'Another one' });
    const id = other.body.data.id;
    expect((await apost('/admin/support/tickets/5/merge', { intoTicketId: 2, reason: 'x' })).body.error.code).toBe('TICKET_CLOSED'); // resolved
    expect((await apost('/admin/support/tickets/6/merge', { intoTicketId: 2, reason: 'x' })).body.error.code).toBe('TICKET_CLOSED'); // merged
    const intoMerged = await apost(`/admin/support/tickets/${id}/merge`, { intoTicketId: 6, reason: 'x' });
    expect([intoMerged.status, intoMerged.body.error.code]).toEqual([409, 'MERGE_NOT_ALLOWED']);
    expect((await apost(`/admin/support/tickets/${id}/merge`, { intoTicketId: 99999, reason: 'x' })).body.error.code).toBe('MERGE_NOT_ALLOWED');
    const own = await apost(`/admin/support/tickets/${id}/merge`, { intoTicketId: id, reason: 'x' });
    expect([own.status, own.body.error.code]).toEqual([409, 'IMMUTABLE']);
    expect((await row('support_ticket', id)).status).toBe('open');
    expect((await apost('/admin/support/tickets/99999/merge', { intoTicketId: 2, reason: 'x' })).status).toBe(404);
  });

  test('resolve: ticket 1 (a system_review flag) is cleared; again is refused; the resolution is required', async () => {
    dispatch.mockClear();
    const res = await apost('/admin/support/tickets/1/resolve', { resolution: 'GPS gap checked, the fare is right' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 1, status: 'resolved', resolution: 'GPS gap checked, the fare is right', resolvedBy: SUPPORT });
    expect(await row('support_ticket', 1)).toMatchObject({ status: 'resolved', resolved_by: SUPPORT });
    expect(sent()).toContainEqual({ to: 'user', userId: OMAR, type: 'TICKET_RESOLVED', params: { ticketId: 1, resolution: 'GPS gap checked, the fare is right' } });
    expect((await audits())[0]).toMatchObject({ action: 'resolve_ticket', target_id: 1 });
    expect((await apost('/admin/support/tickets/1/resolve', { resolution: 'again' })).body.error.code).toBe('TICKET_CLOSED');
    expect((await apost('/admin/support/tickets/4/resolve', { resolution: '   ' })).status).toBe(422);
    expect((await apost('/admin/support/tickets/4/resolve', { resolution: 'x'.repeat(1001) })).status).toBe(422);
    expect((await apost('/admin/support/tickets/4/resolve', {})).status).toBe(422);
    expect((await apost('/admin/support/tickets/99999/resolve', { resolution: 'x' })).status).toBe(404);
    expect((await aget('/admin/support/tickets?status=resolved')).body.data.map(t => t.id)).toContain(1);
  });
});
