// Backend phase B19: the passenger's progress and ending the ride (UC-26 steps 2-6, FR16, FR21, FR22, F26, F44). Real server and sockets; the tracker is
// fed with real fixes over a socket; the clock is the fake one.
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const turf = require('@turf/turf');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { attachSockets } = require('../../src/sockets');
const { computeFares } = require('../../src/services/fare');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const PICKUP = { lng: 35.86, lat: 31.95 }, DROPOFF = { lng: 35.94, lat: 31.95 };
const SEC = 1000, MIN = 60 * SEC;
const LAT_STEP = 0.0045; // about 0.50 km

let ctx, server, io, url, dispatch, n = 0;
const clients = [];
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const ledger = async (bookingId, type) => (await ctx.pool.query('SELECT user_id, amount FROM wallet_transaction WHERE booking_id = ? AND type = ? ORDER BY id', [bookingId, type]))[0].map(r => ({ user: r.user_id, amount: Number(r.amount) }));
const post = async (driver, path, body = {}) => api().post(`/api/v1${path}`).set(await as(driver)).send(body);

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
  const phone = '+96279007' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R19-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R19-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride in progress with accepted bookings. riders: [{ method, cents, plannedKm }]. rate (optional) overrides the ride's rate per km.
async function liveRide({ riders, rate, seats = 3 }) {
  const driverId = await makeUser({ driver: true });
  const departure = new Date(ctx.clock.now().getTime() + 10 * MIN);
  const rideId = await rideRepo.create(ctx.pool, {
    driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: departure, estDurationMin: 18, seats });
  if (rate) await ctx.pool.query('UPDATE ride SET rate_per_km = ? WHERE id = ?', [rate, rideId]);
  const bookings = [];
  for (const r of riders) {
    const passengerId = await makeUser({ cents: r.cents ?? 1000 });
    const c = await ctx.pool.getConnection();
    try {
      await c.beginTransaction();
      expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
      const bookingId = await bookingRepo.createPending(c, {
        rideId, passengerId, pickup: { address: 'p', coord: [PICKUP.lng, PICKUP.lat] }, dropoff: { address: 'd', coord: [DROPOFF.lng, DROPOFF.lat] },
        plannedKm: r.plannedKm ?? 5, paymentMethod: r.method || 'wallet', now: new Date(ctx.clock.now().getTime() - MIN) });
      await bookingRepo.accept(c, bookingId, ctx.clock.now());
      await c.commit();
      bookings.push({ bookingId, passengerId });
    } finally { c.release(); }
  }
  expect((await post(driverId, `/rides/${rideId}/start`, { backgroundLocationGranted: true })).status).toBe(200);
  const socket = await connect(await ctx.userToken(driverId));
  return { rideId, driverId, bookings, socket, step: 0 };
}

// The driver's app sends one fix and the clock moves on 5 s. `steps` moves the car north by that many 0.50 km steps in total (absolute from the first fix).
async function drive(r, step) {
  const ack = await emitAck(r.socket, 'location:update', { rideId: r.rideId, lng: 35.9, lat: 31.95 + step * LAT_STEP, accuracy: 5 });
  ctx.clock.advance(10 * SEC); // 0.50 km in 10 s is 180 km/h: fast, but a real car (the tracker ignores faster jumps)
  expect(ack.ok).toBe(true);
  return ack;
}

const arrive = (r, b) => post(r.driverId, `/bookings/${b.bookingId}/arrived`, PICKUP);
const board = (r, b) => post(r.driverId, `/bookings/${b.bookingId}/on-board`);
const dropOff = (r, b) => post(r.driverId, `/bookings/${b.bookingId}/drop-off`);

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

describe('arriving, boarding and no-shows', () => {
  test('arrival: 149 m from the pickup is accepted, 151 m is refused with the distance, a second arrival is refused', async () => {
    const r = await liveRide({ riders: [{}, {}] });
    const [a, b] = r.bookings;
    const near = turf.destination([PICKUP.lng, PICKUP.lat], 0.149, 90, { units: 'kilometers' }).geometry.coordinates;
    const far = turf.destination([PICKUP.lng, PICKUP.lat], 0.151, 90, { units: 'kilometers' }).geometry.coordinates;

    const tooFar = await post(r.driverId, `/bookings/${b.bookingId}/arrived`, { lng: far[0], lat: far[1] });
    expect([tooFar.status, tooFar.body.error.code]).toEqual([422, 'TOO_FAR_FROM_PICKUP']);
    expect(tooFar.body.error.details.maxM).toBe(150);
    expect(tooFar.body.error.details.distanceM).toBeGreaterThanOrEqual(150);
    expect(tooFar.body.error.details.distanceM).toBeLessThanOrEqual(152);

    dispatch.mockClear();
    const ok = await post(r.driverId, `/bookings/${a.bookingId}/arrived`, { lng: near[0], lat: near[1] });
    expect(ok.status).toBe(200);
    expect(ok.body.data.arrivedAt).not.toBeNull();
    expect(sent()).toContainEqual({ to: 'user', userId: a.passengerId, type: 'DRIVER_ARRIVED', params: { bookingId: a.bookingId, rideId: r.rideId } });
    const again = await arrive(r, a);
    expect([again.status, again.body.error.code]).toEqual([409, 'ALREADY_ARRIVED']);
    expect((await post(r.driverId, `/bookings/${a.bookingId}/arrived`, { lng: 10, lat: 10 })).body.error.code).toBe('OUTSIDE_JORDAN');
    await checksClean(ctx.pool, expect);
  });

  test('boarding needs the arrival first; the km reading is the tracker\'s at that moment; only the ride\'s driver may act', async () => {
    const r = await liveRide({ riders: [{}, {}] });
    const [a, b] = r.bookings;
    const early = await board(r, a);
    expect([early.status, early.body.error.code]).toEqual([409, 'NOT_ARRIVED_YET']);

    await drive(r, 0);
    await drive(r, 1);
    const ack = await drive(r, 2); // about 1.00 km driven
    await arrive(r, a);
    const res = await board(r, a);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('on_board');
    expect(Number((await row('booking', a.bookingId)).km_at_pickup)).toBe(ack.km);
    expect((await board(r, a)).body.error.code).toBe('NOT_ACCEPTED');

    expect((await post(r.driverId, '/bookings/99999/arrived', PICKUP)).status).toBe(404);
    const other = await liveRide({ riders: [{}] });
    expect((await post(other.driverId, `/bookings/${b.bookingId}/arrived`, PICKUP)).status).toBe(404); // another driver's booking
    expect((await api().post(`/api/v1/bookings/${b.bookingId}/arrived`).set(await as(b.passengerId)).send(PICKUP)).body.error.code).toBe('DRIVER_NOT_APPROVED');
    await checksClean(ctx.pool, expect);
  });

  test('no-show: 9 minutes after the arrival is too early (allowedAt), 10 minutes is fine and the deposit goes to the driver', async () => {
    const r = await liveRide({ riders: [{}] });
    const [a] = r.bookings;
    const notYet = await post(r.driverId, `/bookings/${a.bookingId}/no-show`);
    expect([notYet.status, notYet.body.error.code]).toEqual([409, 'NOT_ARRIVED_YET']);

    const arrivedAt = ctx.clock.now();
    await arrive(r, a);
    ctx.clock.advance(9 * MIN);
    const early = await post(r.driverId, `/bookings/${a.bookingId}/no-show`);
    expect([early.status, early.body.error.code]).toEqual([422, 'NO_SHOW_TOO_EARLY']);
    expect(early.body.error.details.allowedAt).toBe(new Date(arrivedAt.getTime() + 10 * MIN).toISOString());

    ctx.clock.advance(MIN);
    dispatch.mockClear();
    const driverBefore = await bal(r.driverId);
    const res = await post(r.driverId, `/bookings/${a.bookingId}/no-show`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('no_show');
    expect(await ledger(a.bookingId, 'deposit_forfeit')).toEqual([{ user: a.passengerId, amount: -1 }, { user: r.driverId, amount: 1 }]);
    expect(await bal(a.passengerId)).toEqual({ w: 9, h: 0 });
    expect((await bal(r.driverId)).w).toBeCloseTo(driverBefore.w + 1, 2);
    const note = sent().find(i => i.type === 'MARKED_NO_SHOW');
    expect(note).toMatchObject({ userId: a.passengerId, params: { bookingId: a.bookingId } });
    expect(note.params.disputeUntil).toMatch(/\d{4}/);
    expect(sent()).toContainEqual({ to: 'user', userId: r.driverId, type: 'DEPOSIT_RECEIVED', params: { bookingId: a.bookingId } });
    expect((await post(r.driverId, `/bookings/${a.bookingId}/no-show`)).body.error.code).toBe('NOT_ARRIVED_YET'); // no longer accepted
    await checksClean(ctx.pool, expect);
  });
});

describe('dropping a passenger off', () => {
  test('the fare uses the stored km readings; a funded wallet pays at once, the hold is released', async () => {
    const r = await liveRide({ riders: [{}, {}] });
    const [a, b] = r.bookings;
    await drive(r, 0);
    await arrive(r, a); await board(r, a); // A boards at km 0
    await drive(r, 1); await drive(r, 2);
    await arrive(r, b);
    const atB = await drive(r, 3);
    const boarded = await board(r, b); // B boards at the tracker's km
    expect(boarded.status).toBe(200);
    expect(Number((await row('booking', b.bookingId)).km_at_pickup)).toBeGreaterThanOrEqual(atB.km - 0.5);
    await drive(r, 4); await drive(r, 5);
    const driverBefore = await bal(r.driverId);

    dispatch.mockClear();
    const res = await dropOff(r, b);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ paid: true, fallback: false, booking: { status: 'completed', paymentStatus: 'paid' } });

    const rowA = await row('booking', a.bookingId), rowB = await row('booking', b.bookingId), ride = await row('ride', r.rideId);
    expect(rowB.km_at_dropoff).not.toBeNull();
    expect(Number(rowB.km_at_dropoff)).toBe(ctx.deps.tracker.kmFor(r.rideId)); // the tracker's km at that moment
    const expected = computeFares({ ratePerKm: ride.rate_per_km, seatsTotal: ride.seats_total, riders: [
      { bookingId: a.bookingId, kmAtPickup: rowA.km_at_pickup, kmAtDropoff: rowB.km_at_dropoff, plannedKm: rowA.planned_km }, // A is still riding
      { bookingId: b.bookingId, kmAtPickup: rowB.km_at_pickup, kmAtDropoff: rowB.km_at_dropoff, plannedKm: rowB.planned_km }] }).find(f => f.bookingId === b.bookingId);
    expect(Number(rowB.fare) * 100).toBeCloseTo(expected.fareCents, 5);
    expect(res.body.data.fare).toBe((expected.fareCents / 100).toFixed(2));
    expect(rowA.status).toBe('on_board');

    expect(await bal(b.passengerId)).toEqual({ w: 10 - Number(rowB.fare), h: 0 });
    expect((await bal(r.driverId)).w).toBeCloseTo(driverBefore.w + Number(rowB.fare), 2);
    const items = sent();
    const types = items.filter(i => i.userId === b.passengerId).map(i => i.type);
    expect(types).toEqual(expect.arrayContaining(['DROPPED_OFF', 'FARE_PAID', 'RATE_TRIP']));
    expect(items.filter(i => i.userId === r.driverId).map(i => i.type)).toEqual(expect.arrayContaining(['FARE_PAID', 'RATE_TRIP']));
    expect((await dropOff(r, b)).body.error.code).toBe('NOT_ON_BOARD'); // already completed
    await checksClean(ctx.pool, expect);
  });

  test('a wallet that cannot cover the fare stays unpaid and keeps the hold (UC-05 5a.1); the passenger is asked to top up', async () => {
    const r = await liveRide({ riders: [{ cents: 100, plannedKm: 8 }], rate: '0.600' }); // balance 1.00, all of it held
    const [a] = r.bookings;
    await drive(r, 0);
    await arrive(r, a); await board(r, a);
    for (let i = 1; i <= 8; i++) await drive(r, i); // about 4 km: fare 4 x 0.60 / 2 = 1.20 > 1.00
    dispatch.mockClear();
    const res = await dropOff(r, a);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ paid: false, booking: { status: 'completed', paymentStatus: 'unpaid' } });
    expect(Number(res.body.data.fare)).toBeGreaterThan(1);
    expect(await bal(a.passengerId)).toEqual({ w: 1, h: 1 });
    expect(sent().find(i => i.type === 'TOP_UP_TO_PAY')).toMatchObject({ userId: a.passengerId, params: { bookingId: a.bookingId, fare: res.body.data.fare } });
    expect(sent().some(i => i.type === 'RATE_TRIP')).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('a cash passenger: the fare is due, the driver is asked to confirm, nothing moves in the wallet', async () => {
    const r = await liveRide({ riders: [{ method: 'cash' }] });
    const [a] = r.bookings;
    await drive(r, 0);
    await arrive(r, a); await board(r, a);
    await drive(r, 1); await drive(r, 2);
    dispatch.mockClear();
    const res = await dropOff(r, a);
    expect(res.status).toBe(200);
    expect(res.body.data.paid).toBe(false);
    expect(res.body.data.booking).toMatchObject({ paymentMethod: 'cash', paymentStatus: 'unpaid' });
    const fare = res.body.data.fare;
    expect(sent()).toContainEqual({ to: 'user', userId: a.passengerId, type: 'CASH_DUE', params: { bookingId: a.bookingId, rideId: r.rideId, fare } });
    expect(sent()).toContainEqual({ to: 'user', userId: r.driverId, type: 'CASH_CONFIRM_REQUEST', params: { bookingId: a.bookingId, rideId: r.rideId, fare } });
    expect(await bal(a.passengerId)).toEqual({ w: 10, h: 1 }); // the deposit stays held until the cash is confirmed
    await checksClean(ctx.pool, expect);
  });

  test('a GPS gap on the trip: no km at drop-off, the fare is by the planned distance, Support gets a note', async () => {
    const r = await liveRide({ riders: [{}] });
    const [a] = r.bookings;
    await drive(r, 0);
    await arrive(r, a); await board(r, a);
    ctx.clock.advance(6 * MIN); // the app was silent for 6 minutes
    await drive(r, 1);
    await drive(r, 2);
    const res = await dropOff(r, a);
    expect(res.status).toBe(200);
    expect(res.body.data.fallback).toBe(true);
    const booking = await row('booking', a.bookingId);
    expect(booking.km_at_dropoff).toBeNull();
    expect(Number(booking.fare)).toBeLessThanOrEqual(0.1); // capped by the planned 5 km at the ride's rate
    const [tickets] = await ctx.pool.query("SELECT description FROM support_ticket WHERE ride_id = ? AND category = 'system_review'", [r.rideId]);
    expect(tickets).toHaveLength(1);
    expect(tickets[0].description).toContain(`GPS_FALLBACK booking ${a.bookingId}`);
    await checksClean(ctx.pool, expect);
  });
});

describe('ending the ride', () => {
  test('a passenger still on board is completed at the distance driven; one who never boarded is cancelled and refunded; the commission is charged once', async () => {
    const r = await liveRide({ riders: [{}, {}] });
    const [onBoard, never] = r.bookings;
    await drive(r, 0);
    await arrive(r, onBoard); await board(r, onBoard);
    for (let i = 1; i <= 4; i++) await drive(r, i);
    const km = ctx.deps.tracker.kmFor(r.rideId);
    expect(km).toBeGreaterThan(1.9);
    const seatsBefore = (await row('ride', r.rideId)).seats_available;

    dispatch.mockClear();
    const driverBefore = await bal(r.driverId);
    const res = await post(r.driverId, `/rides/${r.rideId}/end`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ actualKm: km, cancelledNotBoardedIds: [never.bookingId], ride: { status: 'completed' } });
    expect(res.body.data.fares).toHaveLength(1);
    expect(res.body.data.fares[0]).toMatchObject({ bookingId: onBoard.bookingId, paid: true, fallback: false });
    expect(res.body.data.commission).toMatch(/^\d+\.\d{2}$/);

    const ride = await row('ride', r.rideId);
    expect(ride).toMatchObject({ status: 'completed', ended_by: 'driver' });
    expect(Number(ride.actual_km)).toBe(km);
    const done = await row('booking', onBoard.bookingId);
    expect(done).toMatchObject({ status: 'completed', payment_status: 'paid' });
    expect(Number(done.km_at_dropoff)).toBe(km);
    expect(await row('booking', never.bookingId)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'RIDE_ENDED_NOT_BOARDED' });
    expect(await bal(never.passengerId)).toEqual({ w: 10, h: 0 });
    expect((await row('ride', r.rideId)).seats_available).toBe(seatsBefore + 1);
    const [commission] = await ctx.pool.query("SELECT amount FROM wallet_transaction WHERE ride_id = ? AND type = 'commission'", [r.rideId]);
    expect(commission).toHaveLength(1);
    expect((await bal(r.driverId)).w).toBeCloseTo(driverBefore.w + Number(done.fare) + Number(commission[0].amount), 2); // the fare comes in, the commission (a negative row) goes out

    const items = sent();
    expect(items).toContainEqual({ to: 'user', userId: never.passengerId, type: 'BOOKING_CANCELLED_NOT_BOARDED', params: { bookingId: never.bookingId, rideId: r.rideId } });
    expect(items.filter(i => i.userId === onBoard.passengerId).map(i => i.type)).toEqual(expect.arrayContaining(['DROPPED_OFF', 'FARE_PAID', 'RATE_TRIP']));
    expect(items.filter(i => i.event === 'ride:updated').map(i => i.payload.status)).toEqual(['completed', 'completed']);
    expect(ctx.deps.tracker.kmFor(r.rideId)).toBeNull(); // the tracker forgot the ride

    const again = await post(r.driverId, `/rides/${r.rideId}/end`);
    expect([again.status, again.body.error.code]).toEqual([409, 'RIDE_NOT_IN_PROGRESS']);
    expect((await ctx.pool.query("SELECT id FROM wallet_transaction WHERE ride_id = ? AND type = 'commission'", [r.rideId]))[0]).toHaveLength(1);
    await checksClean(ctx.pool, expect);
  });

  test('a passenger with a GPS gap is dropped off by the planned distance when the ride ends; the others at the distance driven', async () => {
    const r = await liveRide({ riders: [{}, {}] });
    const [gap, clean] = r.bookings;
    await drive(r, 0);
    await arrive(r, gap); await board(r, gap);
    ctx.clock.advance(6 * MIN);
    await drive(r, 1); // the silence puts "gap" in the gap list
    await arrive(r, clean); await board(r, clean); // boards after the gap: clean
    await drive(r, 2); await drive(r, 3);
    const res = await post(r.driverId, `/rides/${r.rideId}/end`);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.fares.map(f => [f.bookingId, f]));
    expect(byId[gap.bookingId].fallback).toBe(true);
    expect(byId[clean.bookingId].fallback).toBe(false);
    expect((await row('booking', gap.bookingId)).km_at_dropoff).toBeNull();
    expect(Number((await row('booking', clean.bookingId)).km_at_dropoff)).toBe(res.body.data.actualKm);
    await checksClean(ctx.pool, expect);
  });

  test('errors: dropping off a booking that is not on board, another driver\'s ride, a driver who is suspended during the ride may still finish it', async () => {
    const r = await liveRide({ riders: [{}] });
    const [a] = r.bookings;
    const notOnBoard = await dropOff(r, a);
    expect([notOnBoard.status, notOnBoard.body.error.code]).toEqual([409, 'NOT_ON_BOARD']);
    const other = await liveRide({ riders: [{}] });
    expect((await post(other.driverId, `/rides/${r.rideId}/end`)).status).toBe(404);
    expect((await post(r.driverId, '/rides/99999/end')).status).toBe(404);
    expect((await post(r.driverId, '/rides/3/end')).status).toBe(404); // seed R3 belongs to Layla

    await ctx.pool.query("UPDATE driver_profile SET driver_status = 'suspended' WHERE user_id = ?", [r.driverId]);
    await drive(r, 0);
    const res = await post(r.driverId, `/rides/${r.rideId}/end`);
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledNotBoardedIds).toEqual([a.bookingId]);
    const ended = await post(r.driverId, `/rides/${r.rideId}/end`);
    expect(ended.body.error.code).toBe('RIDE_NOT_IN_PROGRESS');
    await checksClean(ctx.pool, expect);
  });

  test('the seed ride R3 (in progress): ending it completes Sara on board and cancels nobody who boarded', async () => {
    const res = await post(1, '/rides/3/end');
    expect(res.status).toBe(200);
    expect(res.body.data.ride.status).toBe('completed');
    expect((await row('booking', 4)).status).toBe('completed');
    expect((await row('booking', 13)).status).toBe('no_show');
    await checksClean(ctx.pool, expect);
  });
});
