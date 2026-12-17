// Backend phase B15: search and booking requests (UC-03, UC-04 step 3, FR07, FR08, FR09, FR15, FR21, F6, F47).
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');
const { ammanToday } = require('../../src/lib/time');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5, DANA = 7;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 }; // test rides run straight from A to B
const NEAR_A = { address: 'Near A', lng: 35.86, lat: 31.95 }, NEAR_B = { address: 'Near B', lng: 35.94, lat: 31.95 };
const ABDALI = { address: 'Abdali', lng: 35.9066, lat: 31.964 }, SHMEISANI = { address: 'Shmeisani', lng: 35.895, lat: 31.99 };
const HOUR = 3600 * 1000, MIN = 60 * 1000;

let ctx, dispatch, n = 0, r4DepartureMs;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const at = ms => new Date(ctx.clock.now().getTime() + ms);
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const held = async id => Number((await ctx.pool.query('SELECT held_balance AS h FROM `user` WHERE id = ?', [id]))[0][0].h);
const ask = async (id, body) => api().post('/api/v1/bookings').set(await as(id)).send(body);
const want = (rideId, over = {}) => ({ rideId, pickup: NEAR_A, dropoff: NEAR_B, paymentMethod: 'wallet', ...over });
const searchUrl = (p, d, date) => `/api/v1/rides/search?pickupLng=${p.lng}&pickupLat=${p.lat}&dropoffLng=${d.lng}&dropoffLat=${d.lat}&date=${date}`;
const search = async (id, p, d, date) => api().get(searchUrl(p, d, date)).set(await as(id));

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279003' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R15-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R15-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride from A to B made straight through the repository.
const directRide = async (departureMs, over = {}) => rideRepo.create(ctx.pool, {
  driverId: await makeUser({ driver: true }), start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
  routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: at(departureMs), estDurationMin: 18, seats: 2, ...over });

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
  r4DepartureMs = new Date((await ctx.pool.query('SELECT departure_at FROM ride WHERE id = 4'))[0][0].departure_at).getTime();
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => dispatch.mockClear());

let saraBooking;

describe('search', () => {
  const r4Date = () => ammanToday(new Date(r4DepartureMs));

  test('Sara finds R4 with the fare range for her own segment and the driver rating', async () => {
    const res = await search(SARA, ABDALI, SHMEISANI, r4Date());
    expect(res.status).toBe(200);
    expect(res.body.data.rides.map(r => r.rideId)).toEqual([4]);
    const [r] = res.body.data.rides;
    expect(r.driver).toEqual({ id: LAYLA, fullName: 'Layla Haddad', photoUrl: null, rating: { average: 4.5, count: 2 } });
    expect(r.vehicle.type).toBe('electric');
    expect(r.seatsAvailable).toBe(2);
    expect(r.startAddress).toBe('Abdali, Amman');
    expect(Number(r.fareRange.min)).toBeLessThanOrEqual(Number(r.fareRange.max));
    expect(r.fareRange.max).toMatch(/^\d+\.\d{2}$/);
    expect(r.segmentKm).toBeGreaterThan(2);
    expect(r.pickupDistanceM).toBeLessThan(5);
    expect(res.body.data.alternativeTimes).toEqual([]);
  });

  test("the driver's own ride is not returned to the driver", async () => {
    const res = await search(LAYLA, ABDALI, SHMEISANI, r4Date());
    expect(res.status).toBe(200);
    expect(res.body.data.rides).toEqual([]);
  });

  test('wrong direction gives no rides; another day offers the later ride as an alternative', async () => {
    const swapped = await search(SARA, SHMEISANI, ABDALI, r4Date());
    expect(swapped.body.data.rides).toEqual([]);
    expect(Array.isArray(swapped.body.data.alternativeTimes)).toBe(true);
    expect(swapped.body.data.alternativeTimes.map(r => r.rideId)).not.toContain(4);

    const today = await search(SARA, ABDALI, SHMEISANI, ammanToday(ctx.clock.now()));
    expect(today.body.data.rides).toEqual([]);
    expect(today.body.data.alternativeTimes.map(r => r.rideId)).toContain(4);
  });

  test('F55: no exact match gives the nearby rides with where to meet them, and a request at those points is accepted', async () => {
    const rideId = await directRide(3 * 24 * HOUR);
    const date = ammanToday(at(3 * 24 * HOUR));
    const pickup = { lng: 35.87, lat: 31.9545 }; // 500 m from the A-B line: within the match radius
    const dropoff = { lng: 35.93, lat: 31.977 }; // 3 km from it: outside
    const res = await search(SARA, pickup, dropoff, date);
    expect(res.status).toBe(200);
    expect(res.body.data.rides.map(r => r.rideId)).not.toContain(rideId);
    const item = res.body.data.nearby.find(r => r.rideId === rideId);
    expect(item).toMatchObject({ matchType: 'pickup', meetPickup: { lng: expect.any(Number), lat: expect.any(Number) }, meetDropoff: { lng: expect.any(Number), lat: expect.any(Number) } });
    expect(item.dropoffDistanceM).toBeGreaterThan(1000);
    expect(item.meetPickup.lat).toBeCloseTo(31.95, 4); // on the straight A-B route
    expect(item.meetDropoff.lat).toBeCloseTo(31.95, 4);
    // the passenger requests the ride at the meeting points: the route check passes
    const passenger = await makeUser();
    const asked = await ask(passenger, want(rideId, { pickup: { address: 'Meet here', ...item.meetPickup }, dropoff: { address: 'Leave here', ...item.meetDropoff } }));
    expect(asked.status).toBe(201);
    expect(asked.body.data.plannedKm).toBeCloseTo(item.segmentKm, 1);
    // their own points are still refused, as before (F55 does not loosen the booking rule)
    const other = await makeUser();
    const own = await ask(other, want(rideId, { pickup: { address: 'p', ...pickup }, dropoff: { address: 'd', ...dropoff } }));
    expect([own.status, own.body.error.code]).toEqual([422, 'ROUTE_DOES_NOT_MATCH']);
    // exact results say so, and they have the meeting points too
    const exact = await search(SARA, ABDALI, SHMEISANI, r4Date());
    expect(exact.body.data.rides[0].matchType).toBe('exact');
    expect(exact.body.data.nearby).toEqual([]);
  });

  test('the date must be from today to 7 days ahead; bad input is 422', async () => {
    const plus = d => new Date(ctx.clock.now().getTime() + d * 24 * HOUR);
    const late = await search(SARA, ABDALI, SHMEISANI, ammanToday(plus(8)));
    expect([late.status, late.body.error.code]).toEqual([422, 'DATE_OUT_OF_RANGE']);
    expect((await search(SARA, ABDALI, SHMEISANI, ammanToday(plus(-2)))).body.error.code).toBe('DATE_OUT_OF_RANGE');
    expect((await search(SARA, ABDALI, SHMEISANI, ammanToday(plus(7)))).status).toBe(200);
    expect((await search(SARA, ABDALI, SHMEISANI, 'tomorrow')).body.error.code).toBe('VALIDATION_FAILED');
    expect((await search(SARA, { lng: 10, lat: 10 }, SHMEISANI, r4Date())).body.error.code).toBe('OUTSIDE_JORDAN');
    expect((await api().get('/api/v1/rides/search').set(await as(SARA))).status).toBe(422);
    expect((await api().get(searchUrl(ABDALI, SHMEISANI, r4Date()))).status).toBe(401);
  });
});

describe('requesting a seat', () => {
  test('Sara requests R4 by wallet: pending, the 1.00 deposit is held, the driver is told', async () => {
    const before = await held(SARA);
    const res = await ask(SARA, { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' });
    expect(res.status).toBe(201);
    const b = res.body.data;
    saraBooking = b.id;
    expect(b).toMatchObject({ rideId: 4, status: 'pending', paymentMethod: 'wallet', fare: null, paymentStatus: null, acceptedAt: null, chatOpen: true }); // F54: a request can chat
    expect(b.pickup).toEqual(ABDALI);
    expect(b.plannedKm).toBeGreaterThanOrEqual(0.01);
    expect(b.ride.vehicle.plateNumber).toBeNull();
    expect(b.ride.driver.rating).toEqual({ average: 4.5, count: 2 });
    expect(b.rating).toEqual({ given: null, received: null });
    const expected = Math.min(new Date(b.requestedAt).getTime() + 12 * HOUR, r4DepartureMs - 30 * MIN);
    expect(new Date(b.expiresAt).getTime()).toBe(expected);
    expect(await held(SARA)).toBeCloseTo(before + 1, 2);

    const items = sent();
    const note = items.find(i => i.type === 'BOOKING_REQUEST_RECEIVED');
    expect(note).toMatchObject({ to: 'user', userId: LAYLA, params: { bookingId: b.id, rideId: 4 } });
    expect(note.params.passengerName).toBe('Sara Khalil');
    expect(note.params.departure).toMatch(/\d{4}/);
    expect(items.find(i => i.event === 'booking:updated')).toMatchObject({ room: `user:${LAYLA}`, payload: { bookingId: b.id, status: 'pending' } });
  });

  test('the same ride again is 409; your own ride is 422; a full ride and an unknown ride are refused', async () => {
    const again = await ask(SARA, { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' });
    expect([again.status, again.body.error.code]).toEqual([409, 'ALREADY_REQUESTED']);
    const own = await ask(LAYLA, { rideId: 4, pickup: ABDALI, dropoff: SHMEISANI, paymentMethod: 'wallet' });
    expect([own.status, own.body.error.code]).toEqual([422, 'OWN_RIDE']);
    const full = await ask(SARA, want(5, { pickup: ABDALI, dropoff: SHMEISANI }));
    expect([full.status, full.body.error.code]).toEqual([409, 'RIDE_NOT_AVAILABLE']);
    expect((await ask(SARA, want(99999))).status).toBe(404);
    expect((await ask(SARA, { rideId: 4, pickup: ABDALI })).status).toBe(422);
    expect((await ask(SARA, want(4, { paymentMethod: 'card' }))).status).toBe(422);
  });

  test('a booking by a banned user is refused', async () => {
    const res = await ask(DANA, want(4));
    expect([401, 403]).toContain(res.status);
  });

  test('departure in under 60 minutes is 422; a drop-off 3 km from the route does not match', async () => {
    const soon = await directRide(50 * MIN);
    const tooSoon = await ask(await makeUser(), want(soon));
    expect([tooSoon.status, tooSoon.body.error.code]).toEqual([422, 'DEPARTURE_TOO_SOON']);

    const ok = await directRide(5 * HOUR);
    const far = await ask(await makeUser(), want(ok, { dropoff: { address: 'Far', lng: 35.94, lat: 31.98 } }));
    expect([far.status, far.body.error.code]).toEqual([422, 'ROUTE_DOES_NOT_MATCH']);
    const backwards = await ask(await makeUser(), want(ok, { pickup: NEAR_B, dropoff: NEAR_A }));
    expect(backwards.body.error.code).toBe('ROUTE_DOES_NOT_MATCH');
  });

  test('at most 3 pending requests per passenger and 8 per ride', async () => {
    const p = await makeUser();
    for (let i = 0; i < 3; i++) await pendingRequest(await directRide((3 + i) * HOUR), p);
    const fourth = await ask(p, want(await directRide(8 * HOUR)));
    expect([fourth.status, fourth.body.error.code]).toEqual([422, 'TOO_MANY_PENDING_REQUESTS']);
    expect(await held(p)).toBeCloseTo(3, 2);

    const busy = await directRide(12 * HOUR, { seats: 3 });
    for (let i = 0; i < 8; i++) await pendingRequest(busy, await makeUser());
    const ninth = await ask(await makeUser(), want(busy));
    expect([ninth.status, ninth.body.error.code]).toEqual([422, 'RIDE_PENDING_LIMIT']);
  });

  test('parallel requests by one passenger on different rides cannot pass the limit of 3 pending', async () => {
    const p = await makeUser();
    for (let i = 0; i < 2; i++) await pendingRequest(await directRide((3 + i) * HOUR), p);
    const rides = [await directRide(9 * HOUR), await directRide(10 * HOUR), await directRide(11 * HOUR)];
    const headers = await as(p);
    const results = await Promise.all(rides.map(rideId => api().post('/api/v1/bookings').set(headers).send(want(rideId))));
    expect(results.map(r => r.status).sort()).toEqual([201, 422, 422]);
    for (const r of results.filter(x => x.status === 422)) expect(r.body.error.code).toBe('TOO_MANY_PENDING_REQUESTS');
    expect(await held(p)).toBeCloseTo(3, 2);
  });

  test('expiresAt is 30 minutes before departure when that comes before the 12-hour limit', async () => {
    const rideId = await directRide(3 * HOUR);
    const res = await ask(await makeUser(), want(rideId));
    expect(res.status).toBe(201);
    const departure = new Date(res.body.data.ride.departureAt).getTime();
    expect(new Date(res.body.data.expiresAt).getTime()).toBe(departure - 30 * MIN);
  });

  test('a passenger who is already accepted on a ride cannot book another in the same window', async () => {
    const same = await directRide(r4DepartureMs - ctx.clock.now().getTime());
    const res = await ask(KHALED, want(same));
    expect([res.status, res.body.error.code]).toEqual([422, 'SCHEDULE_OVERLAP']);
  });

  test('money: 0.50 available is not enough; a negative balance is refused', async () => {
    const rideId = await directRide(6 * HOUR);
    const poor = await makeUser({ cents: 50 });
    const res = await ask(poor, want(rideId));
    expect([res.status, res.body.error.code]).toEqual([422, 'INSUFFICIENT_BALANCE']);
    expect(res.body.error.message).toMatch(/1\.00 JOD/);
    expect(await held(poor)).toBe(0);

    const broke = await makeUser({ cents: 0 });
    await ctx.pool.query('UPDATE `user` SET wallet_balance = -0.40 WHERE id = ?', [broke]);
    expect((await ask(broke, want(rideId))).body.error.code).toBe('NEGATIVE_BALANCE');
    await ctx.pool.query('UPDATE `user` SET wallet_balance = 0 WHERE id = ?', [broke]); // put the ledger and the cache back in step
  });

  test('two parallel requests by the same passenger: one 201 and one 409, one deposit held', async () => {
    const rideId = await directRide(7 * HOUR);
    const p = await makeUser();
    const headers = await as(p);
    const results = await Promise.all([0, 1].map(() => api().post('/api/v1/bookings').set(headers).send(want(rideId))));
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(results.find(r => r.status === 409).body.error.code).toBe('ALREADY_REQUESTED');
    expect(await held(p)).toBeCloseTo(1, 2);
  });
});

describe('cancelling and the payment method', () => {
  test('the payment method of a pending booking can change; a paid booking is locked', async () => {
    const res = await api().patch(`/api/v1/bookings/${saraBooking}/payment-method`).set(await as(SARA)).send({ paymentMethod: 'cash' });
    expect([res.status, res.body.data.paymentMethod]).toEqual([200, 'cash']);
    const back = await api().patch(`/api/v1/bookings/${saraBooking}/payment-method`).set(await as(SARA)).send({ paymentMethod: 'wallet' });
    expect(back.body.data.paymentMethod).toBe('wallet');
    const locked = await api().patch('/api/v1/bookings/1/payment-method').set(await as(SARA)).send({ paymentMethod: 'cash' });
    expect([locked.status, locked.body.error.code]).toEqual([409, 'PAYMENT_METHOD_LOCKED']);
    expect((await api().patch(`/api/v1/bookings/${saraBooking}/payment-method`).set(await as(KHALED)).send({ paymentMethod: 'cash' })).status).toBe(404);
    expect((await api().patch(`/api/v1/bookings/${saraBooking}/payment-method`).set(await as(SARA)).send({ paymentMethod: 'x' })).status).toBe(422);
  });

  test("Sara cancels her pending request: the hold is released and the driver is told", async () => {
    const before = await held(SARA);
    const res = await api().post(`/api/v1/bookings/${saraBooking}/cancel`).set(await as(SARA));
    expect(res.status).toBe(200);
    expect(res.body.data.depositRefunded).toBe(true);
    expect(res.body.data.booking).toMatchObject({ id: saraBooking, status: 'cancelled', cancelledBy: 'passenger', reasonCode: 'PASSENGER_CANCELLED', expiresAt: null });
    expect(await held(SARA)).toBeCloseTo(before - 1, 2);
    expect(sent().find(i => i.type === 'BOOKING_CANCELLED_BY_PASSENGER')).toMatchObject({ userId: LAYLA, params: { bookingId: saraBooking, passengerName: 'Sara Khalil' } });

    const again = await api().post(`/api/v1/bookings/${saraBooking}/cancel`).set(await as(SARA));
    expect([again.status, again.body.error.code]).toEqual([409, 'CANNOT_CANCEL']);
  });

  test('a booking that is on board cannot be cancelled (409); somebody else\'s booking is 404 (accepted ones: phase B17)', async () => {
    const onBoard = await api().post('/api/v1/bookings/4/cancel').set(await as(SARA));
    expect([onBoard.status, onBoard.body.error.code]).toEqual([409, 'CANNOT_CANCEL']);
    expect((await api().post('/api/v1/bookings/5/cancel').set(await as(SARA))).status).toBe(404);
    expect((await api().post('/api/v1/bookings/99999/cancel').set(await as(SARA))).status).toBe(404);
  });
});

describe('reading bookings', () => {
  test("Khaled's lists: past includes the finished ones, active is soonest first", async () => {
    const past = await api().get('/api/v1/bookings/mine?status=past').set(await as(KHALED));
    const ids = past.body.data.map(b => b.id);
    expect(ids).toEqual(expect.arrayContaining([2, 3, 11]));
    expect(ids).not.toContain(5);
    expect(past.body.meta).toMatchObject({ page: 1, pageSize: 20, hasMore: false });

    const active = await api().get('/api/v1/bookings/mine').set(await as(KHALED));
    const activeIds = active.body.data.map(b => b.id);
    expect(activeIds).toContain(5);
    expect(activeIds).not.toEqual(expect.arrayContaining([2, 3]));
    const times = active.body.data.map(b => new Date(b.ride.departureAt).getTime());
    expect(times).toEqual([...times].sort((x, y) => x - y));

    const all = await api().get('/api/v1/bookings/mine?status=all&pageSize=2').set(await as(KHALED));
    expect(all.body.data).toHaveLength(2);
    expect(all.body.meta.hasMore).toBe(true);
    expect((await api().get('/api/v1/bookings/mine?status=nope').set(await as(KHALED))).status).toBe(422);
  });

  test('the passenger sees the plate once accepted; a pending booking hides it', async () => {
    const accepted = await api().get('/api/v1/bookings/5').set(await as(KHALED));
    expect(accepted.status).toBe(200);
    expect(accepted.body.data).toMatchObject({ status: 'accepted', chatOpen: true, fareRange: { min: '0.10', max: '0.20' } });
    expect(accepted.body.data.ride.vehicle.plateNumber).toBe('12-34567');
    expect(accepted.body.data.ride.driver.fullName).toBe('Layla Haddad');
    expect(accepted.body.data.passenger).toBeUndefined();

    const pending = await api().get('/api/v1/bookings/6').set(await as(NOUR));
    expect(pending.body.data).toMatchObject({ status: 'pending', chatOpen: true }); // F54
    expect(pending.body.data.ride.vehicle.plateNumber).toBeNull();
    expect(pending.body.data.expiresAt).not.toBeNull();
  });

  test('the ride\'s driver sees the booking with the passenger; anyone else gets 404', async () => {
    const driver = await api().get('/api/v1/bookings/5').set(await as(LAYLA));
    expect(driver.status).toBe(200);
    expect(driver.body.data.passenger).toMatchObject({ id: KHALED, fullName: expect.any(String) });
    expect((await api().get('/api/v1/bookings/5').set(await as(SARA))).status).toBe(404);
    expect((await api().get('/api/v1/bookings/99999').set(await as(SARA))).status).toBe(404);
    expect((await api().get('/api/v1/bookings/5')).status).toBe(401);
  });
});

test('the 6 consistency checks pass after all of this', async () => {
  await checksClean(ctx.pool, expect);
});
