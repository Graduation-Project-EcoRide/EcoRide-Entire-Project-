// Backend phase B20: paying after the trip, cash confirmations and disputes, ratings, history (UC-05, UC-06, UC-09, UC-10, FR09, FR17, FR19, F11, F48).
// The trips are built with the real B18/B19 flow (sockets, tracker, drop-off), so every booking reaches "completed" the way it does in production.
const http = require('http');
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

const SARA = 3, KHALED = 4, LAYLA = 1;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const PICKUP = { lng: 35.86, lat: 31.95 }, DROPOFF = { lng: 35.94, lat: 31.95 };
const SEC = 1000, MIN = 60 * SEC;
const LAT_STEP = 0.0045;

let ctx, server, io, url, dispatch, n = 0;
const clients = [];
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const post = async (id, path, body = {}) => api().post(`/api/v1${path}`).set(await as(id)).send(body);
const get = async (id, path) => api().get(`/api/v1${path}`).set(await as(id));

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
  const phone = '+96279008' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R20-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R20-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A completed trip: one passenger, started, driven `steps` x 0.50 km, boarded at the start and dropped off. Returns the ids and the drop-off answer.
async function completedTrip({ method = 'wallet', cents = 1000, plannedKm = 5, rate, steps = 2 } = {}) {
  const driverId = await makeUser({ driver: true });
  const departure = new Date(ctx.clock.now().getTime() + 10 * MIN);
  const rideId = await rideRepo.create(ctx.pool, {
    driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: departure, estDurationMin: 18, seats: 2 });
  if (rate) await ctx.pool.query('UPDATE ride SET rate_per_km = ? WHERE id = ?', [rate, rideId]);
  const passengerId = await makeUser({ cents });
  const c = await ctx.pool.getConnection();
  let bookingId;
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    bookingId = await bookingRepo.createPending(c, {
      rideId, passengerId, pickup: { address: 'p', coord: [PICKUP.lng, PICKUP.lat] }, dropoff: { address: 'd', coord: [DROPOFF.lng, DROPOFF.lat] },
      plannedKm, paymentMethod: method, now: new Date(ctx.clock.now().getTime() - MIN) });
    await bookingRepo.accept(c, bookingId, ctx.clock.now());
    await c.commit();
  } finally { c.release(); }
  expect((await post(driverId, `/rides/${rideId}/start`, { backgroundLocationGranted: true })).status).toBe(200);
  const socket = await connect(await ctx.userToken(driverId));
  const fix = async step => {
    const ack = await emitAck(socket, 'location:update', { rideId, lng: 35.9, lat: 31.95 + step * LAT_STEP, accuracy: 5 });
    ctx.clock.advance(10 * SEC); // 0.50 km in 10 s is 180 km/h: fast, but a real car (the tracker ignores faster jumps)
    expect(ack.ok).toBe(true);
  };
  await fix(0);
  expect((await post(driverId, `/bookings/${bookingId}/arrived`, PICKUP)).status).toBe(200);
  expect((await post(driverId, `/bookings/${bookingId}/on-board`)).status).toBe(200);
  for (let i = 1; i <= steps; i++) await fix(i);
  const drop = await post(driverId, `/bookings/${bookingId}/drop-off`);
  expect(drop.status).toBe(200);
  return { driverId, passengerId, rideId, bookingId, drop: drop.body.data };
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

describe('paying a wallet fare that was left unpaid', () => {
  test('too little money: 422; after a top-up: paid, the driver is credited, the hold released, both may rate', async () => {
    const t = await completedTrip({ cents: 100, plannedKm: 8, rate: '0.600', steps: 8 }); // fare about 1.20, balance 1.00
    expect(t.drop.paid).toBe(false);
    const fare = Number(t.drop.fare);
    expect(fare).toBeGreaterThan(1);

    const poor = await post(t.passengerId, `/bookings/${t.bookingId}/pay`);
    expect([poor.status, poor.body.error.code]).toEqual([422, 'INSUFFICIENT_BALANCE']);
    expect(poor.body.error.details.fare).toBe(t.drop.fare);
    expect(await bal(t.passengerId)).toEqual({ w: 1, h: 1 });

    await walletRepo.post(ctx.pool, { userId: t.passengerId, type: 'topup', amountCents: 500, cliqReference: `R20-pay-${Date.now()}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
    const driverBefore = await bal(t.driverId);
    dispatch.mockClear();
    const res = await post(t.passengerId, `/bookings/${t.bookingId}/pay`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'completed', paymentStatus: 'paid' });
    expect(await bal(t.passengerId)).toEqual({ w: Number((6 - fare).toFixed(2)), h: 0 });
    expect((await bal(t.driverId)).w).toBeCloseTo(driverBefore.w + fare, 2);
    const types = sent().map(i => `${i.userId}:${i.type}`);
    for (const id of [t.passengerId, t.driverId]) expect(types).toEqual(expect.arrayContaining([`${id}:FARE_PAID`, `${id}:RATE_TRIP`]));

    const again = await post(t.passengerId, `/bookings/${t.bookingId}/pay`);
    expect([again.status, again.body.error.code]).toEqual([409, 'NOT_PAYABLE']);
    expect((await post(t.driverId, `/bookings/${t.bookingId}/pay`)).status).toBe(404); // only the passenger pays
    expect((await post(SARA, `/bookings/${t.bookingId}/pay`)).status).toBe(404);
    await checksClean(ctx.pool, expect);
  });

  test('a booking that is not an unpaid wallet booking is not payable', async () => {
    const paid = await completedTrip();
    expect(paid.drop.paid).toBe(true);
    expect((await post(paid.passengerId, `/bookings/${paid.bookingId}/pay`)).body.error.code).toBe('NOT_PAYABLE');
    expect((await post(KHALED, '/bookings/5/pay')).body.error.code).toBe('NOT_PAYABLE'); // accepted, not completed
    const cash = await completedTrip({ method: 'cash' });
    expect((await post(cash.passengerId, `/bookings/${cash.bookingId}/pay`)).body.error.code).toBe('NOT_PAYABLE');
  });
});

describe('cash', () => {
  test('the passenger confirms, then the driver: paid, the hold is released; confirming again is refused', async () => {
    const t = await completedTrip({ method: 'cash' });
    expect(await bal(t.passengerId)).toEqual({ w: 10, h: 1 });
    dispatch.mockClear();

    const first = await post(t.passengerId, `/bookings/${t.bookingId}/cash/confirm`);
    expect(first.status).toBe(200);
    expect(first.body.data.paid).toBe(false);
    expect(sent()).toContainEqual({ to: 'user', userId: t.driverId, type: 'CASH_CONFIRM_REQUEST', params: { bookingId: t.bookingId, rideId: t.rideId, fare: t.drop.fare } });
    const twice = await post(t.passengerId, `/bookings/${t.bookingId}/cash/confirm`);
    expect([twice.status, twice.body.error.code]).toEqual([409, 'CASH_CONFIRM_NOT_ALLOWED']);

    dispatch.mockClear();
    const second = await post(t.driverId, `/bookings/${t.bookingId}/cash/confirm`);
    expect(second.status).toBe(200);
    expect(second.body.data.paid).toBe(true);
    expect(second.body.data.booking).toMatchObject({ paymentStatus: 'paid' });
    expect(await bal(t.passengerId)).toEqual({ w: 10, h: 0 }); // a cash fare never touches the wallet; only the deposit comes back
    const types = sent().map(i => `${i.userId}:${i.type}`);
    for (const id of [t.passengerId, t.driverId]) expect(types).toEqual(expect.arrayContaining([`${id}:FARE_PAID`, `${id}:RATE_TRIP`]));
    const after = await post(t.driverId, `/bookings/${t.bookingId}/cash/confirm`);
    expect([after.status, after.body.error.code]).toEqual([409, 'CASH_CONFIRM_NOT_ALLOWED']);
    expect((await post(KHALED, `/bookings/${t.bookingId}/cash/confirm`)).status).toBe(404);
    await checksClean(ctx.pool, expect);
  });

  test('both confirm at the same moment: paid once, the deposit comes back once', async () => {
    for (let round = 0; round < 3; round++) {
      const t = await completedTrip({ method: 'cash' });
      const [p, d] = await Promise.all([
        post(t.passengerId, `/bookings/${t.bookingId}/cash/confirm`), post(t.driverId, `/bookings/${t.bookingId}/cash/confirm`)]);
      expect([p.status, d.status]).toEqual([200, 200]);
      expect([p.body.data.paid, d.body.data.paid].filter(Boolean)).toHaveLength(1);
      expect((await row('booking', t.bookingId)).payment_status).toBe('paid');
      expect(await bal(t.passengerId)).toEqual({ w: 10, h: 0 });
    }
    await checksClean(ctx.pool, expect);
  });

  test('the driver reports non-payment after the passenger confirmed: disputed, a ticket, the deposit stays held', async () => {
    const t = await completedTrip({ method: 'cash' });
    const early = await post(t.driverId, `/bookings/${t.bookingId}/cash/report-unpaid`);
    expect([early.status, early.body.error.code]).toEqual([409, 'PASSENGER_NOT_CONFIRMED']);

    await post(t.passengerId, `/bookings/${t.bookingId}/cash/confirm`);
    dispatch.mockClear();
    const res = await post(t.driverId, `/bookings/${t.bookingId}/cash/report-unpaid`);
    expect(res.status).toBe(200);
    expect(res.body.data.booking).toMatchObject({ id: t.bookingId, paymentStatus: 'disputed' });
    const ticket = await row('support_ticket', res.body.data.ticketId);
    expect(ticket).toMatchObject({ category: 'cash_dispute', ride_id: t.rideId, booking_id: t.bookingId, user_id: t.passengerId, status: 'open' });
    expect(await bal(t.passengerId)).toEqual({ w: 10, h: 1 }); // D11: held until Support decides
    const items = sent();
    expect(items).toContainEqual({ to: 'user', userId: t.passengerId, type: 'PAYMENT_DISPUTED', params: { bookingId: t.bookingId, rideId: t.rideId } });
    expect(items).toContainEqual({ to: 'user', userId: t.driverId, type: 'PAYMENT_DISPUTED', params: { bookingId: t.bookingId, rideId: t.rideId } });
    expect(items).toContainEqual({ to: 'admins', roles: ['support'], event: 'admin:ticket', payload: { ticketId: res.body.data.ticketId, category: 'cash_dispute' } });

    const again = await post(t.driverId, `/bookings/${t.bookingId}/cash/report-unpaid`);
    expect([again.status, again.body.error.code]).toEqual([409, 'PASSENGER_NOT_CONFIRMED']);
    expect((await post(t.passengerId, `/bookings/${t.bookingId}/cash/report-unpaid`)).body.error.code).toBe('DRIVER_NOT_APPROVED');
    const wallet = await completedTrip(); // a wallet booking cannot be reported as unpaid cash
    expect((await post(wallet.driverId, `/bookings/${wallet.bookingId}/cash/report-unpaid`)).body.error.code).toBe('PASSENGER_NOT_CONFIRMED');
    await checksClean(ctx.pool, expect);
  });
});

describe('ratings', () => {
  test('the passenger rates the driver once, after payment; before payment, twice, or out of range is refused', async () => {
    const unpaid = await completedTrip({ method: 'cash' });
    const early = await post(unpaid.passengerId, `/bookings/${unpaid.bookingId}/rating`, { rating: 5 });
    expect([early.status, early.body.error.code]).toEqual([409, 'RATING_NOT_ALLOWED']);

    const t = await completedTrip();
    for (const bad of [6, 0, 3.5, '5']) expect([bad, (await post(t.passengerId, `/bookings/${t.bookingId}/rating`, { rating: bad })).status]).toEqual([bad, 422]);
    expect((await post(t.passengerId, `/bookings/${t.bookingId}/rating`, { rating: 4, review: 'x'.repeat(501) })).status).toBe(422);
    expect((await post(t.passengerId, `/bookings/${t.bookingId}/rating`, {})).status).toBe(422);

    const res = await post(t.passengerId, `/bookings/${t.bookingId}/rating`, { rating: 5, review: '  Clean car, on time  ' });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ bookingId: t.bookingId, rating: 5, review: 'Clean car, on time' });
    expect(await row('booking', t.bookingId)).toMatchObject({ rating_for_driver: 5, review_for_driver: 'Clean car, on time', rating_for_passenger: null });
    const again = await post(t.passengerId, `/bookings/${t.bookingId}/rating`, { rating: 1 });
    expect([again.status, again.body.error.code]).toEqual([409, 'RATING_NOT_ALLOWED']);
    expect((await row('booking', t.bookingId)).rating_for_driver).toBe(5); // never edited

    const profile = await get(SARA, `/users/${t.driverId}/profile`);
    expect(profile.body.data.rating.asDriver).toEqual({ average: 5, count: 1 });
    expect((await post(KHALED, `/bookings/${t.bookingId}/rating`, { rating: 3 })).status).toBe(404);
  });

  test('the driver rates the passenger; a review of 500 emoji is accepted (characters, not bytes); no review is stored as null', async () => {
    const t = await completedTrip();
    const emoji = '😀'.repeat(500);
    const res = await post(t.driverId, `/bookings/${t.bookingId}/rating`, { rating: 4, review: emoji });
    expect(res.status).toBe(201);
    expect((await row('booking', t.bookingId)).review_for_passenger).toBe(emoji);
    expect((await post(t.driverId, `/bookings/${t.bookingId}/rating`, { rating: 2 })).body.error.code).toBe('RATING_NOT_ALLOWED');

    const t2 = await completedTrip();
    const none = await post(t2.driverId, `/bookings/${t2.bookingId}/rating`, { rating: 3, review: '   ' });
    expect(none.body.data).toEqual({ bookingId: t2.bookingId, rating: 3, review: null });
  });

  test('GET /ratings/pending lists the paid trips not yet rated, for both roles, and shrinks as they are rated', async () => {
    const t = await completedTrip();
    const cash = await completedTrip({ method: 'cash' }); // unpaid: not listed yet

    const asPassenger = await get(t.passengerId, '/ratings/pending');
    expect(asPassenger.status).toBe(200);
    expect(asPassenger.body.data).toHaveLength(1);
    expect(asPassenger.body.data[0]).toMatchObject({ bookingId: t.bookingId, role: 'passenger', otherUser: { id: t.driverId, photoUrl: null } });
    expect(asPassenger.body.meta).toMatchObject({ page: 1, pageSize: 20, hasMore: false });
    expect((await get(cash.passengerId, '/ratings/pending')).body.data).toEqual([]);

    const asDriver = await get(t.driverId, '/ratings/pending');
    expect(asDriver.body.data.map(r => [r.bookingId, r.role, r.otherUser.id])).toEqual([[t.bookingId, 'driver', t.passengerId]]);

    await post(t.passengerId, `/bookings/${t.bookingId}/rating`, { rating: 5 });
    expect((await get(t.passengerId, '/ratings/pending')).body.data).toEqual([]);
    expect((await get(t.driverId, '/ratings/pending')).body.data).toHaveLength(1); // the driver has not rated yet

    await post(cash.passengerId, `/bookings/${cash.bookingId}/cash/confirm`);
    await post(cash.driverId, `/bookings/${cash.bookingId}/cash/confirm`);
    expect((await get(cash.passengerId, '/ratings/pending')).body.data.map(r => r.bookingId)).toEqual([cash.bookingId]); // now paid
    expect((await get(t.passengerId, '/ratings/pending?pageSize=0')).status).toBe(422);
    expect((await api().get('/api/v1/ratings/pending')).status).toBe(401);
  });
});

describe('history (UC-10, F48)', () => {
  test("Khaled's past bookings carry the fare, the payment status and the ratings", async () => {
    const res = await get(KHALED, '/bookings/mine?status=past');
    const byId = Object.fromEntries(res.body.data.map(b => [b.id, b]));
    expect(byId[2]).toMatchObject({ status: 'completed', fare: '0.40', paymentStatus: 'paid', rating: { given: 4, received: null } });
    expect(byId[3]).toMatchObject({ status: 'completed', fare: '0.30', paymentStatus: 'paid' });
    const sara = await get(SARA, '/bookings/mine?status=past');
    expect(sara.body.data.find(b => b.id === 1)).toMatchObject({ fare: '1.35', paymentStatus: 'paid', rating: { given: 5, received: 5 } });
  });

  test("Layla's past rides show the outcome and the money; a new user has an empty history", async () => {
    const res = await get(LAYLA, '/rides/mine?status=past');
    const r1 = res.body.data.find(r => r.id === 1);
    expect(r1).toMatchObject({ status: 'completed', completedBookings: 2, fareTotal: '1.75' });
    const fresh = await makeUser();
    const empty = await get(fresh, '/bookings/mine?status=past');
    expect(empty.body).toEqual({ data: [], meta: { page: 1, pageSize: 20, hasMore: false } });
  });
});
