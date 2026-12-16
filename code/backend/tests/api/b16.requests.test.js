// Backend phase B16: the driver's side of booking requests (UC-14, FR15, F14, F37, NFR07): lists, accept, reject.
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 }; // test rides run straight from A to B
const NEAR_A = { address: 'Near A', lng: 35.86, lat: 31.95 }, NEAR_B = { address: 'Near B', lng: 35.94, lat: 31.95 };
const ABDALI = { address: 'Abdali', lng: 35.9066, lat: 31.964 }, SHMEISANI = { address: 'Shmeisani', lng: 35.895, lat: 31.99 };
const HOUR = 3600 * 1000, MIN = 60 * 1000;

let ctx, dispatch, n = 0;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const at = ms => new Date(ctx.clock.now().getTime() + ms);
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const held = async id => Number((await ctx.pool.query('SELECT held_balance AS h FROM `user` WHERE id = ?', [id]))[0][0].h);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const accept = async (driver, bookingId) => api().post(`/api/v1/bookings/${bookingId}/accept`).set(await as(driver)).send({});
const reject = async (driver, bookingId, body) => api().post(`/api/v1/bookings/${bookingId}/reject`).set(await as(driver)).send(body);
const ask = async (id, body) => api().post('/api/v1/bookings').set(await as(id)).send(body);
const want = (rideId, over = {}) => ({ rideId, pickup: NEAR_A, dropoff: NEAR_B, paymentMethod: 'wallet', ...over });

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279004' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R16-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R16-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride from A to B (a new driver) made straight through the repository. Returns { rideId, driverId }.
async function directRide(departureMs, { seats = 2, driverId } = {}) {
  const driver = driverId || await makeUser({ driver: true });
  const rideId = await rideRepo.create(ctx.pool, {
    driverId: driver, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: at(departureMs), estDurationMin: 18, seats });
  return { rideId, driverId: driver };
}

// A pending request with its 1.00 hold, made through the repositories.
async function pendingRequest(rideId, passengerId) {
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    const id = await bookingRepo.createPending(c, { rideId, passengerId, pickup: { address: 'p', coord: [NEAR_A.lng, NEAR_A.lat] }, dropoff: { address: 'd', coord: [NEAR_B.lng, NEAR_B.lat] }, plannedKm: 5, paymentMethod: 'wallet', now: ctx.clock.now() });
    await c.commit();
    return id;
  } finally { c.release(); }
}

beforeAll(async () => {
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => dispatch.mockClear());

describe('the lists', () => {
  test("Layla sees Nour's pending request on R4 with her profile and points; Omar and a passenger are refused", async () => {
    const res = await api().get('/api/v1/rides/4/requests').set(await as(LAYLA));
    expect(res.status).toBe(200);
    expect(res.body.data.map(b => b.id)).toEqual([6]);
    const [b] = res.body.data;
    expect(b).toMatchObject({ status: 'pending', rideId: 4, paymentMethod: 'wallet' });
    expect(b.passenger).toMatchObject({ id: NOUR, photoUrl: null, rating: { average: null, count: 0 } });
    expect(b.passenger.fullName).toEqual(expect.any(String));
    expect(b.pickup.address).toEqual(expect.any(String));
    expect(b.dropoff).toMatchObject({ lng: expect.any(Number), lat: expect.any(Number) });
    expect(b.plannedKm).toEqual(expect.any(Number));
    expect(b.fareRange.min).toMatch(/^\d+\.\d{2}$/);
    expect(b.expiresAt).not.toBeNull();

    expect((await api().get('/api/v1/rides/4/requests').set(await as(OMAR))).status).toBe(404);
    expect((await api().get('/api/v1/rides/4/requests').set(await as(SARA))).body.error.code).toBe('DRIVER_NOT_APPROVED');
    expect((await api().get('/api/v1/rides/99999/requests').set(await as(LAYLA))).status).toBe(404);
    expect((await api().get('/api/v1/rides/4/requests')).status).toBe(401);
  });

  test('every booking of the ride, optionally by status', async () => {
    const all = await api().get('/api/v1/rides/4/bookings').set(await as(LAYLA));
    expect(all.body.data.map(b => b.id)).toEqual([5, 6]);
    const acceptedOnly = await api().get('/api/v1/rides/4/bookings?status=accepted').set(await as(LAYLA));
    expect(acceptedOnly.body.data.map(b => b.id)).toEqual([5]);
    expect(acceptedOnly.body.data[0].ride.vehicle.plateNumber).toBe('12-34567');
    expect((await api().get('/api/v1/rides/4/bookings?status=nope').set(await as(LAYLA))).status).toBe(422);
    expect((await api().get('/api/v1/rides/4/bookings').set(await as(OMAR))).status).toBe(404);
  });
});

describe('accepting', () => {
  test("accepting Nour's request: a seat is taken, her hold stays as the deposit, she is told", async () => {
    const heldBefore = await held(NOUR);
    const res = await accept(LAYLA, 6);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rideFull: false, autoRejectedIds: [], cancelledOverlapIds: [] });
    expect(res.body.data.booking).toMatchObject({ id: 6, status: 'accepted', chatOpen: true, expiresAt: null });
    expect(res.body.data.booking.acceptedAt).not.toBeNull();
    expect((await row('ride', 4)).seats_available).toBe(1);
    expect(await held(NOUR)).toBe(heldBefore);

    const items = sent();
    expect(items).toContainEqual({ to: 'user', userId: NOUR, type: 'BOOKING_ACCEPTED', params: { bookingId: 6, rideId: 4 } });
    expect(items).toContainEqual({ to: 'room', room: `user:${LAYLA}`, event: 'ride:updated', payload: { rideId: 4, status: 'available', seatsAvailable: 1 } });
    expect(items.find(i => i.event === 'booking:updated' && i.room === `user:${NOUR}`).payload).toMatchObject({ bookingId: 6, status: 'accepted' });
    await checksClean(ctx.pool, expect);
  });

  test('accepting again is 409 NOT_PENDING; another driver gets 404; a passenger is refused', async () => {
    const again = await accept(LAYLA, 6);
    expect([again.status, again.body.error.code]).toEqual([409, 'NOT_PENDING']);
    expect((await accept(OMAR, 6)).status).toBe(404);
    expect((await accept(LAYLA, 99999)).status).toBe(404);
    expect((await api().post('/api/v1/bookings/6/accept').set(await as(SARA)).send({})).body.error.code).toBe('DRIVER_NOT_APPROVED');
    expect((await api().post('/api/v1/bookings/6/accept').set(await as(LAYLA)).send({ x: 1 })).status).toBe(422);
  });

  test('the last seat: the ride becomes full and every other pending request is rejected with its hold released', async () => {
    const first = await makeUser(), second = await makeUser();
    const b1 = (await ask(first, { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' })).body.data.id;
    const b2 = (await ask(second, { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' })).body.data.id;
    expect(await held(second)).toBe(1);
    dispatch.mockClear();

    const res = await accept(LAYLA, b1);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rideFull: true, autoRejectedIds: [b2], cancelledOverlapIds: [] });
    expect(await row('ride', 4)).toMatchObject({ status: 'full', seats_available: 0 });
    expect(await row('booking', b2)).toMatchObject({ status: 'rejected', reason_code: 'RIDE_FULL' });
    expect(await held(second)).toBe(0);
    expect(await held(first)).toBe(1);
    expect(sent()).toContainEqual({ to: 'user', userId: second, type: 'BOOKING_REJECTED', params: { bookingId: b2, rideId: 4, reason: 'RIDE_FULL' } });

    const late = await ask(await makeUser(), { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' });
    expect([late.status, late.body.error.code]).toEqual([409, 'RIDE_NOT_AVAILABLE']);
    await checksClean(ctx.pool, expect);
  });

  test('two parallel accepts for the last seat: one 200, one 409 RIDE_FULL, the other request ends rejected', async () => {
    for (let round = 0; round < 3; round++) {
      const { rideId, driverId } = await directRide(5 * HOUR, { seats: 1 });
      const p1 = await makeUser(), p2 = await makeUser();
      const b1 = await pendingRequest(rideId, p1), b2 = await pendingRequest(rideId, p2);
      const headers = await as(driverId);
      const results = await Promise.all([b1, b2].map(id => api().post(`/api/v1/bookings/${id}/accept`).set(headers).send({})));
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      expect(results.find(r => r.status === 409).body.error.code).toBe('RIDE_FULL');
      const winner = results.find(r => r.status === 200).body.data.booking.id;
      const loser = winner === b1 ? b2 : b1;
      expect(await row('booking', winner)).toMatchObject({ status: 'accepted' });
      expect(await row('booking', loser)).toMatchObject({ status: 'rejected', reason_code: 'RIDE_FULL' });
      expect(await held(winner === b1 ? p1 : p2)).toBe(1);
      expect(await held(winner === b1 ? p2 : p1)).toBe(0);
      expect((await row('ride', rideId)).status).toBe('full');
    }
    await checksClean(ctx.pool, expect);
  });

  test('a request whose time ran out expires on the spot (F37): 409 REQUEST_EXPIRED, hold released, passenger told', async () => {
    const { rideId, driverId } = await directRide(3 * HOUR);
    const p = await makeUser();
    const bookingId = (await ask(p, want(rideId))).body.data.id; // expires 30 minutes before departure: in 2.5 hours
    expect(await held(p)).toBe(1);
    const start = ctx.clock.now();
    try {
      ctx.clock.advance(2 * HOUR + 31 * MIN);
      dispatch.mockClear();
      const res = await accept(driverId, bookingId);
      expect([res.status, res.body.error.code]).toEqual([409, 'REQUEST_EXPIRED']);
      expect(await row('booking', bookingId)).toMatchObject({ status: 'expired' });
      expect(await held(p)).toBe(0);
      expect((await row('ride', rideId)).seats_available).toBe(2);
      expect(sent()).toContainEqual({ to: 'user', userId: p, type: 'BOOKING_EXPIRED', params: { bookingId, rideId } });
      expect((await accept(driverId, bookingId)).body.error.code).toBe('NOT_PENDING');
    } finally { ctx.clock.set(start); }
    await checksClean(ctx.pool, expect);
  });

  test('accepting cancels the passenger\'s overlapping pending request on another ride (OVERLAP_ACCEPTED)', async () => {
    const one = await directRide(6 * HOUR), two = await directRide(6 * HOUR + 10 * MIN);
    const p = await makeUser();
    const b1 = await pendingRequest(one.rideId, p), b2 = await pendingRequest(two.rideId, p);
    expect(await held(p)).toBe(2);
    dispatch.mockClear();

    const res = await accept(one.driverId, b1);
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledOverlapIds).toEqual([b2]);
    expect(await row('booking', b2)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'OVERLAP_ACCEPTED' });
    expect(await held(p)).toBe(1);
    expect(sent()).toContainEqual({ to: 'user', userId: p, type: 'BOOKING_CANCELLED_OVERLAP', params: { bookingId: b2, rideId: two.rideId } });
    await checksClean(ctx.pool, expect);
  });

  test('an accept racing with a new request by the same passenger in the same window: no 500, nothing is left inconsistent', async () => {
    for (let round = 0; round < 6; round++) {
      const one = await directRide(8 * HOUR), two = await directRide(8 * HOUR + 5 * MIN);
      const p = await makeUser();
      const b1 = await pendingRequest(one.rideId, p);
      const [acc, req] = await Promise.all([
        api().post(`/api/v1/bookings/${b1}/accept`).set(await as(one.driverId)).send({}),
        ask(p, want(two.rideId)),
      ]);
      expect(acc.status).toBe(200);
      expect([201, 422]).toContain(req.status);
      if (req.status === 422) expect(req.body.error.code).toBe('SCHEDULE_OVERLAP');
      // the passenger holds the deposit of every live booking and nothing more
      const [[live]] = await ctx.pool.query("SELECT COUNT(*) AS n FROM booking WHERE passenger_id = ? AND status IN ('pending','accepted','on_board')", [p]);
      expect(await held(p)).toBe(Number(live.n));
    }
    await checksClean(ctx.pool, expect);
  });
});

describe('rejecting', () => {
  test('a reason code is required and must be one of the list', async () => {
    const { rideId, driverId } = await directRide(4 * HOUR);
    const bookingId = await pendingRequest(rideId, await makeUser());
    expect((await reject(driverId, bookingId, {})).status).toBe(422);
    expect((await reject(driverId, bookingId, { reasonCode: 'BECAUSE' })).status).toBe(422);
    expect((await row('booking', bookingId)).status).toBe('pending');
  });

  test('PICKUP_TOO_FAR: the reason is stored, the hold released, the passenger told; a second reject is 409', async () => {
    const { rideId, driverId } = await directRide(4 * HOUR);
    const p = await makeUser();
    const bookingId = await pendingRequest(rideId, p);
    expect(await held(p)).toBe(1);

    const res = await reject(driverId, bookingId, { reasonCode: 'PICKUP_TOO_FAR' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: bookingId, status: 'rejected', reasonCode: 'PICKUP_TOO_FAR', expiresAt: null });
    expect((await row('booking', bookingId)).reason_code).toBe('PICKUP_TOO_FAR');
    expect(await held(p)).toBe(0);
    expect(sent()).toContainEqual({ to: 'user', userId: p, type: 'BOOKING_REJECTED', params: { bookingId, rideId, reason: 'PICKUP_TOO_FAR' } });

    const again = await reject(driverId, bookingId, { reasonCode: 'OTHER' });
    expect([again.status, again.body.error.code]).toEqual([409, 'NOT_PENDING']);
    expect((await reject(OMAR, bookingId, { reasonCode: 'OTHER' })).status).toBe(404);
    expect((await accept(driverId, bookingId)).body.error.code).toBe('NOT_PENDING');
    await checksClean(ctx.pool, expect);
  });

  test('the passenger sees the outcome in their lists', async () => {
    const res = await api().get('/api/v1/bookings/mine?status=past').set(await as(KHALED));
    expect(res.status).toBe(200);
    const nour = await api().get('/api/v1/bookings/6').set(await as(NOUR));
    expect(nour.body.data).toMatchObject({ status: 'accepted', chatOpen: true });
    expect(nour.body.data.ride.vehicle.plateNumber).toBe('12-34567');
  });
});

describe('retryOnDeadlock (MySQL error 1213)', () => {
  const { retryOnDeadlock } = require('../../src/db/tx');
  const deadlock = () => Object.assign(new Error('Deadlock found'), { errno: 1213 });

  test('a deadlock victim runs once more and the second result is used', async () => {
    let calls = 0;
    expect(await retryOnDeadlock(async () => { if (++calls === 1) throw deadlock(); return 'done'; })).toBe('done');
    expect(calls).toBe(2);
  });

  test('a second deadlock is not hidden, and other errors are not retried', async () => {
    let calls = 0;
    await expect(retryOnDeadlock(async () => { calls++; throw deadlock(); })).rejects.toMatchObject({ errno: 1213 });
    expect(calls).toBe(2);
    calls = 0;
    await expect(retryOnDeadlock(async () => { calls++; throw new Error('other'); })).rejects.toThrow('other');
    expect(calls).toBe(1);
  });
});
