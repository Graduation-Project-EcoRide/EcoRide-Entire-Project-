// Backend phase B14: offering, listing and editing rides (UC-12, UC-13, UC-22, FR01, FR13, FR14, FR24). Routes come from the approved fake maps server.
const request = require('supertest');
const turf = require('@turf/turf');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { startFakeMaps, haversineM } = require('../fakes/mapsServer');
const { createOsrm } = require('../../src/integrations/osrm');
const { createNominatim } = require('../../src/integrations/nominatim');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');
const { ammanToday } = require('../../src/lib/time');

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5;
const A = { address: 'Start', lng: 35.85, lat: 31.95 };
const B = { address: 'End', lng: 35.95, lat: 31.95 };
const SHMEISANI = { address: 'Shmeisani', lng: 35.9, lat: 31.99 };
const HOUR = 3600 * 1000;

let ctx, maps, dispatch, n = 0;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const at = ms => new Date(ctx.clock.now().getTime() + ms);
const iso = ms => at(ms).toISOString();
const key = pts => pts.map(p => `${p.lng},${p.lat}`).join(';');
const body = (over = {}) => ({ start: A, end: B, departureAt: iso(3 * HOUR), seats: 3, ...over });
const create = async (id, over) => api().post('/api/v1/rides').set(await as(id)).send(body(over));
const edit = async (id, rideId, over) => api().patch(`/api/v1/rides/${rideId}`).set(await as(id)).send(over);
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const rideRow = async id => (await ctx.pool.query('SELECT * FROM ride WHERE id = ?', [id]))[0][0];
const bal = async id => (await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]))[0][0];

// The route the fake maps server answers for A -> B: straight line, haversine x 1.25, about 40 km/h.
const fakeMetres = (...pts) => pts.slice(1).reduce((s, p, i) => s + haversineM([pts[i].lng, pts[i].lat], [p.lng, p.lat]), 0) * 1.25;

// A fresh active user who is an approved driver with this wallet balance (cents).
async function makeDriver({ cents = 1000, capacity = 4, status = 'approved', date = '2031-01-01' } = {}) {
  const phone = '+96279002' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Driver ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  await ctx.pool.query(
    "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, ?, ?, 'Leaf', 'Red', 'electric', ?, ?)",
    [id, status, `R14-${n}`, capacity, date]);
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R14-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride made straight through the repository (no API call), for set-ups.
const directRide = (driverId, departureMs, over = {}) => rideRepo.create(ctx.pool, {
  driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] }, routeCoords: [[A.lng, A.lat], [B.lng, B.lat]],
  stops: [], departureAt: at(departureMs), estDurationMin: 18, seats: 2, ...over });

// A pending request (with its 1.00 hold), made through the repositories.
async function pendingRequest(rideId, passengerId, pickup, dropoff) {
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    const id = await bookingRepo.createPending(c, { rideId, passengerId, pickup: { address: 'p', coord: pickup }, dropoff: { address: 'd', coord: dropoff }, plannedKm: 5, paymentMethod: 'wallet', now: ctx.clock.now() });
    await c.commit();
    return id;
  } finally { c.release(); }
}

beforeAll(async () => {
  maps = await startFakeMaps();
  ctx = await makeApp({ deps: { maps: { osrm: createOsrm({ baseUrl: maps.url, timeoutMs: 200 }), nominatim: createNominatim({ baseUrl: maps.url, timeoutMs: 200 }) } } });
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); await maps.close(); rebuildTestDb(); });
beforeEach(() => { maps.reset(); dispatch.mockClear(); });

describe('creating a ride: the rules', () => {
  test('the departure must be 90 minutes to 7 days ahead; both limits are included', async () => {
    const early = await create(await makeDriver(), { departureAt: iso(90 * 60 * 1000 - 1000) });
    expect([early.status, early.body.error.code]).toEqual([422, 'DEPARTURE_OUT_OF_WINDOW']);
    expect(early.body.error.details).toEqual({ earliest: iso(90 * 60 * 1000), latest: iso(7 * 24 * HOUR) });
    expect((await create(await makeDriver(), { departureAt: iso(80 * 60 * 1000) })).status).toBe(422);
    expect((await create(await makeDriver(), { departureAt: iso(7 * 24 * HOUR + 1000) })).body.error.code).toBe('DEPARTURE_OUT_OF_WINDOW');
    expect((await create(await makeDriver(), { departureAt: iso(-HOUR) })).status).toBe(422);
    expect((await create(await makeDriver(), { departureAt: iso(90 * 60 * 1000) })).status).toBe(201); // exactly 90 minutes
    expect((await create(await makeDriver(), { departureAt: iso(7 * 24 * HOUR) })).status).toBe(201); // exactly 7 days
  });

  test('seats: 1 up to the vehicle capacity minus one', async () => {
    const d = await makeDriver({ capacity: 4 });
    const over = await create(d, { seats: 4 });
    expect([over.status, over.body.error.code, over.body.error.details]).toEqual([422, 'SEATS_OUT_OF_RANGE', { max: 3 }]);
    for (const seats of [0, -1, 1.5, '3']) expect([seats, (await create(d, { seats })).status]).toEqual([seats, 422]);
    expect((await create(await makeDriver({ capacity: 2 }), { seats: 2 })).body.error.details).toEqual({ max: 1 });
    expect((await create(await makeDriver({ capacity: 2 }), { seats: 1 })).status).toBe(201);
    expect((await create(d, { seats: 3 })).status).toBe(201);
  });

  test('at most 5 stops; a stop that adds more than 15 km is refused (exactly 15 km is fine)', async () => {
    const d = await makeDriver();
    const six = Array.from({ length: 6 }, (_, i) => ({ address: `S${i}`, lng: 35.86 + i * 0.01, lat: 31.95 }));
    expect((await create(d, { stops: six })).status).toBe(422);

    maps.route(key([A, SHMEISANI, B]), { distance: 30000, duration: 2000 });
    maps.route(key([A, B]), { distance: 10000, duration: 900 });
    const far = await create(d, { stops: [SHMEISANI] });
    expect([far.status, far.body.error.code]).toEqual([422, 'STOP_DETOUR_TOO_LONG']);
    expect(far.body.error.details).toEqual({ stopIndex: 0, extraKm: 20, maxKm: 15 });

    maps.reset();
    const second = { address: 'Second', lng: 35.92, lat: 31.96 };
    maps.route(key([A, SHMEISANI, second, B]), { distance: 40000, duration: 2500 });
    maps.route(key([A, second, B]), { distance: 30000, duration: 2000 }); // without stop 0: +10 km, fine
    maps.route(key([A, SHMEISANI, B]), { distance: 20000, duration: 1500 }); // without stop 1: +20 km, too far
    const which = await create(d, { stops: [SHMEISANI, second] });
    expect([which.status, which.body.error.details.stopIndex]).toEqual([422, 1]);

    maps.reset();
    maps.route(key([A, SHMEISANI, B]), { distance: 25000, duration: 1800 });
    maps.route(key([A, B]), { distance: 10000, duration: 900 });
    expect((await create(d, { stops: [SHMEISANI] })).status).toBe(201); // 15.00 km extra is allowed
  });

  test('OSRM trouble and points outside Jordan', async () => {
    const d = await makeDriver();
    maps.fail('osrm', 'http500');
    expect((await create(d)).body.error.code).toBe('ROUTING_UNAVAILABLE');
    maps.reset();
    maps.noRoute(key([A, B]));
    expect((await create(d)).body.error.code).toBe('NO_ROUTE');
    maps.reset();
    for (const bad of [{ end: { address: 'Cairo', lng: 31.2, lat: 30.0 } }, { stops: [{ address: 'Far', lng: 40, lat: 31.9 }] }]) {
      const res = await create(d, bad);
      expect([res.status, res.body.error.code]).toEqual([422, 'OUTSIDE_JORDAN']);
    }
    expect((await ctx.pool.query('SELECT id FROM ride WHERE driver_id = ?', [d]))[0]).toHaveLength(0);
  });

  test('a ride may not depart after the re-verification date (Jordan date); the date itself is allowed', async () => {
    const departure = at(3 * HOUR);
    const d = await makeDriver({ date: ammanToday(departure) });
    expect((await create(d, { departureAt: departure.toISOString() })).status).toBe(201);
    const later = await create(d, { departureAt: iso(3 * HOUR + 2 * 24 * HOUR) });
    expect([later.status, later.body.error.code]).toEqual([422, 'RIDE_AFTER_REVERIFICATION']);
    expect(later.body.error.details.reverificationDate).toBe(ammanToday(departure));
  });

  test('the available balance must cover the driver minimum (5.00)', async () => {
    const poor = await makeDriver({ cents: 499 });
    const res = await create(poor);
    expect([res.status, res.body.error.code, res.body.error.details]).toEqual([422, 'BALANCE_BELOW_DRIVER_MINIMUM', { required: '5.00', available: '4.99' }]);
    expect((await create(await makeDriver({ cents: 500 }))).status).toBe(201);
    const none = await create(await makeDriver({ cents: 0 }));
    expect(none.body.error.details.available).toBe('0.00');
  });

  test('only an approved driver without a vehicle change waiting', async () => {
    const omar = await create(OMAR);
    expect([omar.status, omar.body.error.code]).toEqual([409, 'VEHICLE_CHANGE_PENDING']);
    const sara = await create(SARA);
    expect([sara.status, sara.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
    expect((await create(NOUR)).status).toBe(403); // application still pending
    expect((await create(await makeDriver({ status: 'suspended' }))).status).toBe(403);
    expect((await api().post('/api/v1/rides').send(body())).status).toBe(401);
  });

  test('no overlap with the driver\'s own rides or with a booking where they are a passenger (F22)', async () => {
    const r4 = await rideRow(4);
    const sameTime = new Date(r4.departure_at.getTime() + 5 * 60 * 1000).toISOString();
    const own = await create(LAYLA, { departureAt: sameTime }); // R4 is Layla's own ride
    expect([own.status, own.body.error.code]).toEqual([422, 'SCHEDULE_OVERLAP']);

    await ctx.pool.query("INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', 'R14-KH', 'Leaf', 'Red', 'electric', 4, '2031-01-01')", [KHALED]);
    const asPassenger = await create(KHALED, { departureAt: sameTime }); // Khaled has an accepted booking on R4
    expect([asPassenger.status, asPassenger.body.error.code]).toEqual([422, 'SCHEDULE_OVERLAP']);
    const after = new Date(r4.departure_at.getTime() + (r4.est_duration_min + 30) * 60 * 1000).toISOString(); // touching ends do not overlap
    expect((await create(KHALED, { departureAt: after })).status).toBe(201);
  });

  test('at most 4 active rides: the 5th is refused, and two creations at once with one place left give exactly one ride', async () => {
    const full = await makeDriver();
    for (const h of [20, 30, 40, 50]) await directRide(full, h * HOUR);
    const fifth = await create(full);
    expect([fifth.status, fifth.body.error.code]).toEqual([422, 'ACTIVE_RIDE_LIMIT']);
    expect(fifth.body.error.message).toBe('Active ride limit reached: complete or cancel a ride first.');

    const d = await makeDriver();
    for (const h of [20, 30, 40]) await directRide(d, h * HOUR);
    const results = await Promise.all([create(d, { departureAt: iso(3 * HOUR) }), create(d, { departureAt: iso(6 * HOUR) })]);
    expect(results.map(r => r.status).sort()).toEqual([201, 422]);
    expect(results.find(r => r.status === 422).body.error.code).toBe('ACTIVE_RIDE_LIMIT');
    expect(await rideRepo.countActiveByDriver(ctx.pool, d)).toBe(4);
  });

  test('a completed or cancelled ride frees a place', async () => {
    const d = await makeDriver();
    const ids = [];
    for (const h of [20, 30, 40, 50]) ids.push(await directRide(d, h * HOUR));
    expect((await create(d)).status).toBe(422);
    await rideRepo.cancel(ctx.pool, ids[0], 'driver', 'test', ctx.clock.now());
    expect((await create(d)).status).toBe(201);
  });
});

describe('creating a ride: the result', () => {
  test('Layla offers a ride: Available, the rate and vehicle type copied, the OSRM route stored; the 5th active ride is refused', async () => {
    const res = await create(LAYLA, { departureAt: iso(3 * HOUR) });
    expect(res.status).toBe(201);
    const metres = fakeMetres(A, B);
    expect(res.body.data).toMatchObject({
      status: 'available', ratePerKm: '0.040', vehicleType: 'electric', seatsTotal: 3, seatsAvailable: 3, stops: [], actualKm: null,
      counts: { pending: 0, accepted: 0, onBoard: 0 }, startedAt: null, endedAt: null, cancelledBy: null, cancelReason: null,
      start: { address: 'Start', lng: 35.85, lat: 31.95 }, end: { address: 'End', lng: 35.95, lat: 31.95 },
      estDurationMin: Math.ceil(metres / 11 / 60), route: [[35.85, 31.95], [35.95, 31.95]],
    });
    expect(res.body.data.distanceKm).toBeCloseTo(turf.distance([35.85, 31.95], [35.95, 31.95], { units: 'kilometers' }), 1);
    expect(res.body.data.estArrivalAt).toBe(new Date(at(3 * HOUR).getTime() + res.body.data.estDurationMin * 60000).toISOString());
    const row = await rideRow(res.body.data.id);
    expect([row.driver_id, row.status, row.rate_per_km, row.vehicle_type, row.seats_available]).toEqual([LAYLA, 'available', '0.040', 'electric', 3]);

    expect((await create(LAYLA, { departureAt: iso(6 * HOUR), seats: 2 })).status).toBe(201); // R3, R4 + two new = 4 active
    const fifth = await create(LAYLA, { departureAt: iso(9 * HOUR) });
    expect([fifth.status, fifth.body.error.code]).toEqual([422, 'ACTIVE_RIDE_LIMIT']);
  });

  test('stops are numbered and the route runs through them in order', async () => {
    const d = await makeDriver();
    const res = await create(d, { stops: [SHMEISANI] });
    expect(res.status).toBe(201);
    expect(res.body.data.stops).toEqual([{ seq: 1, address: 'Shmeisani', lng: 35.9, lat: 31.99 }]);
    expect(res.body.data.route).toEqual([[35.85, 31.95], [35.9, 31.99], [35.95, 31.95]]);
    expect((await rideRow(res.body.data.id)).stops).toEqual([{ seq: 1, address: 'Shmeisani', lng: 35.9, lat: 31.99 }]);
  });

  test('the departure time is stored in whole seconds even when the app sends fractions', async () => {
    const d = await makeDriver();
    const res = await create(d, { departureAt: new Date(at(3 * HOUR).getTime() + 900).toISOString() });
    expect(res.status).toBe(201);
    expect(res.body.data.departureAt).toBe(iso(3 * HOUR));
  });

  test('input is validated', async () => {
    const d = await makeDriver();
    for (const bad of [{ start: undefined }, { end: { address: '', lng: 35.9, lat: 31.9 } }, { departureAt: 'tomorrow' }, { departureAt: undefined }, { extra: 1 }, { stops: 'x' }]) {
      const res = await create(d, bad);
      expect([bad, res.status, res.body.error.code]).toEqual([bad, 422, 'VALIDATION_FAILED']);
    }
  });
});

describe('editing a ride', () => {
  test('after a passenger is accepted only more seats are allowed (R4, R5)', async () => {
    const locked = await edit(LAYLA, 4, { departureAt: iso(26 * HOUR) });
    expect([locked.status, locked.body.error.code, locked.body.error.message]).toEqual([409, 'RIDE_LOCKED_AFTER_ACCEPTANCE', 'Cancel and create a new ride to change this.']);
    expect((await edit(LAYLA, 4, { start: A })).body.error.code).toBe('RIDE_LOCKED_AFTER_ACCEPTANCE');
    expect((await edit(LAYLA, 4, { seats: 3, departureAt: iso(26 * HOUR) })).status).toBe(409); // seats together with anything else
    const tooMany = await edit(LAYLA, 4, { seats: 4 });
    expect([tooMany.status, tooMany.body.error.code, tooMany.body.error.details]).toEqual([422, 'SEATS_OUT_OF_RANGE', { max: 3 }]);
    for (const seats of [2, 3]) expect([seats, (await edit(LAYLA, 4, { seats })).body.error.code]).toEqual([seats, 'SEATS_CAN_ONLY_INCREASE']);
    const below = await edit(OMAR, 5, { seats: 1 }); // R5 has two accepted passengers
    expect([below.status, below.body.error.code]).toEqual([422, 'SEATS_BELOW_ACCEPTED']);

    const more = await edit(OMAR, 5, { seats: 3 }); // R5 is full with 2 seats
    expect(more.status).toBe(200);
    expect(more.body.data).toMatchObject({ status: 'available', seatsTotal: 3, seatsAvailable: 1, counts: { accepted: 2 } });
    expect(await rideRow(5)).toMatchObject({ status: 'available', seats_total: 3, seats_available: 1 });
    await checksClean(ctx.pool, expect);
  });

  test('only the driver, only a ride that has not started, and the body needs at least one known field', async () => {
    expect((await edit(OMAR, 4, { seats: 3 })).status).toBe(404); // R4 is Layla's
    expect((await edit(LAYLA, 99999, { seats: 2 })).status).toBe(404);
    for (const rideId of [1, 3, 6, 7]) { // completed, in progress, cancelled, expired
      const res = await edit(LAYLA === (await rideRow(rideId)).driver_id ? LAYLA : OMAR, rideId, { seats: 2 });
      expect([rideId, res.status, res.body.error.code]).toEqual([rideId, 409, 'RIDE_NOT_EDITABLE']);
    }
    const d = await makeDriver();
    const rideId = await directRide(d, 5 * HOUR);
    for (const bad of [{}, { extra: 1 }, { seats: 0 }, { seats: 'x' }, { departureAt: 'soon' }, { stops: [1] }]) {
      expect([bad, (await edit(d, rideId, bad)).status]).toEqual([bad, 422]);
    }
    expect((await api().patch(`/api/v1/rides/${rideId}`).send({ seats: 2 })).status).toBe(401);
  });

  test('before any acceptance everything can change: time, seats, places; the route is recalculated', async () => {
    const d = await makeDriver();
    const first = (await create(d, { departureAt: iso(3 * HOUR) })).body.data;
    const moved = await edit(d, first.id, { departureAt: iso(4 * HOUR) });
    expect(moved.status).toBe(200);
    expect(moved.body.data.departureAt).toBe(iso(4 * HOUR));
    expect(moved.body.data.route).toEqual(first.route); // the route was not recalculated

    const seats = await edit(d, first.id, { seats: 2 });
    expect([seats.body.data.seatsTotal, seats.body.data.seatsAvailable, seats.body.data.status]).toEqual([2, 2, 'available']);

    const stops = await edit(d, first.id, { stops: [SHMEISANI], end: { address: 'New end', lng: 35.96, lat: 31.96 } });
    expect(stops.status).toBe(200);
    expect(stops.body.data.stops).toHaveLength(1);
    expect(stops.body.data.end.address).toBe('New end');
    expect(stops.body.data.route).toEqual([[35.85, 31.95], [35.9, 31.99], [35.96, 31.96]]);
    expect(stops.body.data.estDurationMin).toBe(Math.ceil(fakeMetres(A, SHMEISANI, { lng: 35.96, lat: 31.96 }) / 11 / 60));

    const cleared = await edit(d, first.id, { stops: [] });
    expect(cleared.body.data.stops).toEqual([]);
    expect((await rideRow(first.id)).stops).toBeNull();
  });

  test('the same rules as creating: window, schedule overlap (not with itself), re-verification date, detour, OSRM trouble', async () => {
    // The re-verification date must cover every ride made below (the latest is 8 h 5 min ahead), whatever the time of day: a date taken only 5 hours ahead
    // fell on the next Jordan day for rides 8 hours ahead when the test ran between 16:00 and 19:00 Jordan time. The "too late" ride below is 3 days away.
    const d = await makeDriver({ date: ammanToday(at(9 * HOUR)) });
    const a = (await create(d, { departureAt: iso(3 * HOUR) })).body.data;
    const b = (await create(d, { departureAt: iso(8 * HOUR) })).body.data;

    expect((await edit(d, a.id, { departureAt: iso(30 * 60 * 1000) })).body.error.code).toBe('DEPARTURE_OUT_OF_WINDOW');
    expect((await edit(d, a.id, { seats: 4 })).body.error.code).toBe('SEATS_OUT_OF_RANGE');
    const overlap = await edit(d, a.id, { departureAt: iso(8 * HOUR + 5 * 60 * 1000) }); // on top of ride b
    expect([overlap.status, overlap.body.error.code]).toEqual([422, 'SCHEDULE_OVERLAP']);
    expect((await edit(d, a.id, { departureAt: iso(3 * HOUR + 10 * 60 * 1000) })).status).toBe(200); // overlapping only itself is fine

    const late = await edit(d, b.id, { departureAt: iso(5 * HOUR + 3 * 24 * HOUR) });
    expect([late.status, late.body.error.code]).toEqual([422, 'RIDE_AFTER_REVERIFICATION']);

    maps.route(key([A, SHMEISANI, B]), { distance: 40000, duration: 2000 });
    maps.route(key([A, B]), { distance: 10000, duration: 900 });
    expect((await edit(d, a.id, { stops: [SHMEISANI] })).body.error.code).toBe('STOP_DETOUR_TOO_LONG');
    maps.reset();
    maps.fail('osrm', 'timeout');
    expect((await edit(d, a.id, { end: { address: 'X', lng: 35.97, lat: 31.97 } })).body.error.code).toBe('ROUTING_UNAVAILABLE');
    maps.reset();
    expect((await rideRow(a.id)).end_address).toBe('End'); // nothing changed by the refused edits
  });

  test('pending requests after a route change: the ones that no longer match are cancelled and released, the others keep a new distance, all are told (F38)', async () => {
    const d = await makeDriver();
    const ride = (await create(d, { departureAt: iso(3 * HOUR) })).body.data; // A -> B, a horizontal line
    const sara = await pendingRequest(ride.id, SARA, [35.86, 31.95], [35.94, 31.95]); // on the old route only
    const khaled = await pendingRequest(ride.id, KHALED, [35.85, 31.96], [35.85, 32.04]); // on the NEW route only (north)
    const heldBefore = (await bal(SARA)).h;

    const res = await edit(d, ride.id, { end: { address: 'North', lng: 35.85, lat: 32.05 } });
    expect(res.status).toBe(200);
    expect(res.body.data.counts.pending).toBe(1);

    const [[s]] = await ctx.pool.query('SELECT status, cancelled_by, reason_code, planned_km FROM booking WHERE id = ?', [sara]);
    expect(s).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'ROUTE_CHANGED' });
    expect((await bal(SARA)).h).toBe(String((Number(heldBefore) - 1).toFixed(2))); // the 1.00 hold is released
    const [[k]] = await ctx.pool.query('SELECT status, planned_km FROM booking WHERE id = ?', [khaled]);
    expect(k.status).toBe('pending');
    expect(Number(k.planned_km)).toBeCloseTo(8.9, 1); // the new segment along the new route (was 5.00)

    expect(sent().filter(i => i.userId === SARA).map(i => i.type)).toEqual(['BOOKING_CANCELLED_ROUTE_CHANGED']);
    expect(sent().filter(i => i.userId === KHALED).map(i => i.type)).toEqual(['RIDE_UPDATED']);
    await checksClean(ctx.pool, expect);
  });

  test('a change of time only keeps every pending request and tells them; a change of seats alone tells nobody', async () => {
    const d = await makeDriver();
    const ride = (await create(d, { departureAt: iso(3 * HOUR) })).body.data;
    const req = await pendingRequest(ride.id, SARA, [35.86, 31.95], [35.94, 31.95]);
    await edit(d, ride.id, { departureAt: iso(4 * HOUR) });
    expect((await ctx.pool.query('SELECT status FROM booking WHERE id = ?', [req]))[0][0].status).toBe('pending');
    expect(sent().map(i => [i.userId, i.type])).toEqual([[SARA, 'RIDE_UPDATED']]);
    dispatch.mockClear();
    await edit(d, ride.id, { seats: 1 });
    expect(sent()).toEqual([]);
    await checksClean(ctx.pool, expect);
  });
});

describe('listing and reading rides', () => {
  test('GET /rides/mine: upcoming is soonest first, past and all are newest first, and it pages', async () => {
    const mine = async q => (await api().get(`/api/v1/rides/mine${q}`).set(await as(LAYLA))).body;
    const upcoming = await mine('');
    const times = upcoming.data.map(r => r.departureAt);
    expect([...times].sort()).toEqual(times);
    expect(upcoming.data.map(r => r.status).every(s => ['available', 'full', 'in_progress'].includes(s))).toBe(true);
    expect(upcoming.data[0].id).toBe(3); // R3 is in progress and departed first
    expect(upcoming.data[upcoming.data.length - 1].id).toBe(4); // R4 leaves tomorrow
    expect(upcoming.data[0]).toMatchObject({ startAddress: 'Sweileh', endAddress: 'Abdali, Amman', vehicleType: 'electric', ratePerKm: '0.040' });
    expect(upcoming.data[0]).not.toHaveProperty('route');

    const past = await mine('?status=past');
    expect(past.data.map(r => r.id)).toEqual([7, 1]); // newest first: R7 (expired, Nov 5), R1 (completed, Oct 12)
    expect(past.data[1]).toMatchObject({ status: 'completed', actualKm: 31.21, endedBy: 'driver' });
    expect(past.data[0]).toMatchObject({ status: 'expired' });

    const all = await mine('?status=all&pageSize=3');
    expect(all.data).toHaveLength(3);
    expect(all.meta).toEqual({ page: 1, pageSize: 3, hasMore: true });
    const allTimes = all.data.map(r => r.departureAt);
    expect([...allTimes].sort().reverse()).toEqual(allTimes);
    expect((await api().get('/api/v1/rides/mine?status=soon').set(await as(LAYLA))).status).toBe(422);
  });

  test('a suspended driver role can read its rides; passengers and applicants cannot', async () => {
    const suspended = await makeDriver({ status: 'suspended' });
    const res = await api().get('/api/v1/rides/mine').set(await as(suspended));
    expect([res.status, res.body.data]).toEqual([200, []]);
    expect((await api().get('/api/v1/rides/mine').set(await as(SARA))).body.error.code).toBe('DRIVER_NOT_APPROVED');
    expect((await api().get('/api/v1/rides/mine').set(await as(NOUR))).status).toBe(403);
    expect((await api().get('/api/v1/rides/mine')).status).toBe(401);
  });

  test('the driver sees the full view; everyone else the public view without counts, GPS distance, cancel details, phone or plate', async () => {
    const own = await api().get('/api/v1/rides/4').set(await as(LAYLA));
    expect(own.status).toBe(200);
    expect(own.body.data).toMatchObject({ id: 4, status: 'available', counts: { pending: 1, accepted: 1, onBoard: 0 }, actualKm: null, cancelledBy: null });
    expect(own.body.data.stops.map(s => s.address)).toEqual(['Shmeisani', 'Jubeiha']);

    const pub = await api().get('/api/v1/rides/4').set(await as(SARA));
    expect(pub.status).toBe(200);
    expect(pub.body.data).toMatchObject({
      id: 4, status: 'available',
      driver: { id: LAYLA, fullName: 'Layla Haddad', photoUrl: null, rating: { average: 4.5, count: 2 } },
      vehicle: { model: 'Nissan Leaf', color: 'White', type: 'electric' },
    });
    for (const hidden of ['counts', 'actualKm', 'cancelledBy', 'cancelReason']) expect(pub.body.data).not.toHaveProperty(hidden);
    expect(JSON.stringify(pub.body)).not.toMatch(/phone|plate|12-34567|\+96279/);
    expect(pub.body.data.route.length).toBeGreaterThan(1);
  });

  test('a ride that is not open is visible only to the driver and to people with a booking on it', async () => {
    const get = async (user, id) => api().get(`/api/v1/rides/${id}`).set(await as(user));
    expect((await get(SARA, 1)).status).toBe(200); // completed, Sara has booking 1 on it
    expect((await get(NOUR, 1)).status).toBe(404);
    expect((await get(KHALED, 6)).status).toBe(200); // cancelled, Khaled has booking 10 on it
    expect((await get(NOUR, 6)).status).toBe(404);
    expect((await get(LAYLA, 1)).body.data.actualKm).toBe(31.21); // the driver
    expect((await get(NOUR, 5)).status).toBe(200); // R5 was open to everyone (full)
    expect((await get(SARA, 99999)).status).toBe(404);
    expect((await get(SARA, 'abc')).status).toBe(422);
    expect((await api().get('/api/v1/rides/4')).status).toBe(401);
  });
});
