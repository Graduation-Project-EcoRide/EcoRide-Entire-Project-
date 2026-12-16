// Backend phase B18: starting a ride and the live driver location (UC-26 step 1, FR11, FR16, F4, F44, F50). Real server and socket.io-client
// connections; the clock is the fake one, so the 5-second rhythm costs no waiting.
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { attachSockets } = require('../../src/sockets');
const { createTracker } = require('../../src/sockets/tracker');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const SEC = 1000, MIN = 60 * SEC;
const LAT_STEP = 0.0045; // about 0.50 km of latitude

let ctx, server, io, url, dispatch, n = 0;
const clients = [];
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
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
const emitAck = (socket, event, payload) => new Promise(resolve => socket.emit(event, payload, resolve));

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279006' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R18-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R18-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride from A to B departing `departIn` ms after the clock now. Returns { rideId, driverId, departure }.
async function setupRide(departIn) {
  const driverId = await makeUser({ driver: true });
  const departure = new Date(ctx.clock.now().getTime() + departIn);
  const rideId = await rideRepo.create(ctx.pool, {
    driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: departure, estDurationMin: 18, seats: 2 });
  return { rideId, driverId, departure };
}

async function addBooking(rideId, { accept = true } = {}) {
  const passengerId = await makeUser();
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    const bookingId = await bookingRepo.createPending(c, { rideId, passengerId, pickup: { address: 'p', coord: [35.86, 31.95] }, dropoff: { address: 'd', coord: [35.94, 31.95] }, plannedKm: 5, paymentMethod: 'wallet', now: new Date(ctx.clock.now().getTime() - MIN) });
    if (accept) await bookingRepo.accept(c, bookingId, ctx.clock.now());
    await c.commit();
    return { bookingId, passengerId };
  } finally { c.release(); }
}

const start = async (driver, rideId, body = { backgroundLocationGranted: true }) => api().post(`/api/v1/rides/${rideId}/start`).set(await as(driver)).send(body);
const fix = (socket, rideId, lat, lng = 35.9, extra = {}) => emitAck(socket, 'location:update', { rideId, lng, lat, ...extra });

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

describe('starting a ride', () => {
  test('the window opens 15 minutes before departure (included) and closes 30 minutes after (included)', async () => {
    const { rideId, driverId, departure } = await setupRide(20 * MIN);
    const { passengerId } = await addBooking(rideId);
    const tooEarly = await start(driverId, rideId);
    expect([tooEarly.status, tooEarly.body.error.code]).toEqual([422, 'START_WINDOW_CLOSED']);
    expect(tooEarly.body.error.details).toEqual({ opensAt: new Date(departure.getTime() - 15 * MIN).toISOString(), closesAt: new Date(departure.getTime() + 30 * MIN).toISOString() });

    ctx.clock.set(new Date(departure.getTime() - 15 * MIN - SEC));
    expect((await start(driverId, rideId)).status).toBe(422);
    ctx.clock.set(new Date(departure.getTime() - 15 * MIN));
    dispatch.mockClear();
    const res = await start(driverId, rideId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: rideId, status: 'in_progress' });
    expect(res.body.data.startedAt).toBe(new Date(departure.getTime() - 15 * MIN).toISOString());
    expect(await row('ride', rideId)).toMatchObject({ status: 'in_progress' });
    const items = sent();
    expect(items).toContainEqual({ to: 'user', userId: passengerId, type: 'RIDE_STARTED', params: { rideId } });
    expect(items.filter(i => i.event === 'ride:updated').map(i => i.room).sort()).toEqual([`ride:${rideId}`, `user:${driverId}`].sort());

    const again = await start(driverId, rideId);
    expect([again.status, again.body.error.code]).toEqual([409, 'RIDE_NOT_STARTABLE']);

    const late = await setupRide(0); // departs now
    await addBooking(late.rideId);
    ctx.clock.advance(30 * MIN);
    expect((await start(late.driverId, late.rideId)).status).toBe(200); // exactly 30 minutes after: included
    const tooLate = await setupRide(-31 * MIN);
    await addBooking(tooLate.rideId);
    expect((await start(tooLate.driverId, tooLate.rideId)).body.error.code).toBe('START_WINDOW_CLOSED');
  });

  test('a ride with only a pending request cannot start; the location permission is required; only the driver can start', async () => {
    const { rideId, driverId } = await setupRide(10 * MIN);
    await addBooking(rideId, { accept: false });
    const none = await start(driverId, rideId);
    expect([none.status, none.body.error.code]).toEqual([422, 'NO_ACCEPTED_BOOKING']);

    const ready = await setupRide(10 * MIN);
    await addBooking(ready.rideId);
    const denied = await start(ready.driverId, ready.rideId, { backgroundLocationGranted: false });
    expect([denied.status, denied.body.error.code]).toEqual([422, 'LOCATION_PERMISSION_REQUIRED']);
    expect((await start(ready.driverId, ready.rideId, {})).body.error.code).toBe('VALIDATION_FAILED');
    expect((await row('ride', ready.rideId)).status).toBe('available');
    expect((await start(LAYLA, ready.rideId)).status).toBe(404); // another driver's ride
    expect((await api().post(`/api/v1/rides/${ready.rideId}/start`).set(await as(SARA)).send({ backgroundLocationGranted: true })).body.error.code).toBe('DRIVER_NOT_APPROVED');
    expect((await start(ready.driverId, 99999)).status).toBe(404);
  });
});

describe('live location over sockets', () => {
  let ride, driverSocket, passengerSocket, events, passengerId;

  beforeAll(async () => {
    ride = await setupRide(10 * MIN);
    ({ passengerId } = await addBooking(ride.rideId));
    expect((await start(ride.driverId, ride.rideId)).status).toBe(200);
    driverSocket = await connect(await ctx.userToken(ride.driverId));
    passengerSocket = await connect(await ctx.userToken(passengerId));
    expect((await emitAck(driverSocket, 'ride:join', { rideId: ride.rideId })).ok).toBe(true);
    expect((await emitAck(passengerSocket, 'ride:join', { rideId: ride.rideId })).ok).toBe(true);
    events = collect(passengerSocket, 'ride:location');
  });

  test('before the first fix there is no location yet', async () => {
    const res = await api().get(`/api/v1/rides/${ride.rideId}/location`).set(await as(passengerId));
    expect([res.status, res.body.error.code]).toEqual([404, 'NO_LOCATION_YET']);
  });

  test('four fixes 10 s apart, 0.50 km each: about 1.50 km, saved on the ride, shown to the passenger', async () => {
    let ack;
    for (let i = 0; i < 4; i++) {
      ack = await fix(driverSocket, ride.rideId, 31.95 + i * LAT_STEP);
      expect(ack.ok).toBe(true);
      expect(ack.ignored).toBeUndefined();
      ctx.clock.advance(10 * SEC);
    }
    expect(ack.km).toBeGreaterThan(1.48);
    expect(ack.km).toBeLessThan(1.52);
    expect(Number((await row('ride', ride.rideId)).actual_km)).toBe(ack.km);
    expect(await waitFor(() => events.length === 4)).toBe(true);
    expect(events[3]).toMatchObject({ rideId: ride.rideId, lng: 35.9 });
    expect(events[3].lat).toBeCloseTo(31.95 + 3 * LAT_STEP, 6);
    expect(Number.isNaN(Date.parse(events[3].at))).toBe(false);
  });

  test('a fix 2 s later is THROTTLED; accuracy 80 is LOW_ACCURACY; a 5 m move adds no distance but is still shown', async () => {
    const kmBefore = ctx.deps.tracker.kmFor(ride.rideId);
    const shown = events.length;
    ctx.clock.advance(2 * SEC - 10 * SEC); // the clock was moved on by 10 s after the last fix: go back to 2 s after it
    expect(await fix(driverSocket, ride.rideId, 31.95 + 4 * LAT_STEP)).toEqual({ ok: true, ignored: 'THROTTLED' });
    ctx.clock.advance(10 * SEC);
    expect(await fix(driverSocket, ride.rideId, 31.95 + 4 * LAT_STEP, 35.9, { accuracy: 80 })).toEqual({ ok: true, ignored: 'LOW_ACCURACY' });
    ctx.clock.advance(10 * SEC);
    const small = await fix(driverSocket, ride.rideId, 31.95 + 3 * LAT_STEP + 0.000045, 35.9, { accuracy: 8 }); // about 5 m from the last counted point
    expect(small).toEqual({ ok: true, km: kmBefore });
    expect(await waitFor(() => events.length === shown + 1)).toBe(true); // only the last one was sent on
    expect(Number((await row('ride', ride.rideId)).actual_km)).toBe(kmBefore);
    ctx.clock.advance(10 * SEC);
  });

  test('only the ride\'s driver may send: the passenger, an admin, a stranger and a ride that is not in progress are refused', async () => {
    expect(await fix(passengerSocket, ride.rideId, 31.95)).toEqual({ ok: false, error: 'NOT_RIDE_DRIVER' });
    const admin = await connect(await ctx.adminToken(1));
    expect(await fix(admin, ride.rideId, 31.95)).toEqual({ ok: false, error: 'NOT_RIDE_DRIVER' });
    const layla = await connect(await ctx.userToken(LAYLA));
    expect(await fix(layla, ride.rideId, 31.95)).toEqual({ ok: false, error: 'NOT_RIDE_DRIVER' });
    expect(await fix(layla, 4, 31.95)).toEqual({ ok: false, error: 'RIDE_NOT_IN_PROGRESS' }); // her own R4 has not started
    expect(await fix(driverSocket, 99999, 31.95)).toEqual({ ok: false, error: 'NOT_RIDE_DRIVER' });
    expect(await fix(driverSocket, ride.rideId, 10.0, 10.0)).toEqual({ ok: false, error: 'OUTSIDE_JORDAN' });
    for (const bad of [{}, { rideId: ride.rideId, lng: 'x', lat: 31.9 }, { rideId: ride.rideId, lng: 35.9 }, { rideId: ride.rideId, lng: 35.9, lat: 31.9, extra: 1 }]) {
      expect(await emitAck(driverSocket, 'location:update', bad)).toEqual({ ok: false, error: 'VALIDATION_FAILED' });
    }
  });

  test('the last position over REST: the passenger and the driver may read it, a stranger may not', async () => {
    const res = await api().get(`/api/v1/rides/${ride.rideId}/location`).set(await as(passengerId));
    expect(res.status).toBe(200);
    expect(res.body.data.lng).toBe(35.9);
    expect(res.body.data.lat).toBeCloseTo(31.95 + 3 * LAT_STEP + 0.000045, 6);
    expect(Number.isNaN(Date.parse(res.body.data.updatedAt))).toBe(false);
    expect((await api().get(`/api/v1/rides/${ride.rideId}/location`).set(await as(ride.driverId))).status).toBe(200);
    const stranger = await api().get(`/api/v1/rides/${ride.rideId}/location`).set(await as(KHALED));
    expect([stranger.status, stranger.body.error.code]).toEqual([403, 'FORBIDDEN']);
    expect((await api().get(`/api/v1/rides/${ride.rideId}/location`)).status).toBe(401);
    expect((await api().get('/api/v1/rides/99999/location').set(await as(KHALED))).status).toBe(404);
    const notStarted = await api().get('/api/v1/rides/4/location').set(await as(LAYLA));
    expect([notStarted.status, notStarted.body.error.code]).toEqual([409, 'RIDE_NOT_IN_PROGRESS']);
  });

  test('after a server restart the distance continues from the saved value', async () => {
    const saved = Number((await row('ride', ride.rideId)).actual_km);
    const original = ctx.deps.tracker;
    ctx.deps.tracker = createTracker({ pool: ctx.pool, logger: ctx.deps.logger, notifier: ctx.deps.notifier }); // a new process: no memory
    try {
      expect(ctx.deps.tracker.kmFor(ride.rideId)).toBeNull();
      expect((await api().get(`/api/v1/rides/${ride.rideId}/location`).set(await as(passengerId))).body.error.code).toBe('NO_LOCATION_YET');
      const ack = await fix(driverSocket, ride.rideId, 32.2);
      expect(ack).toEqual({ ok: true, km: saved }); // the first fix after a restart only sets the reference point
      ctx.clock.advance(10 * SEC);
      const next = await fix(driverSocket, ride.rideId, 32.2 + LAT_STEP);
      expect(next.km).toBeGreaterThan(saved + 0.48);
      expect(Number((await row('ride', ride.rideId)).actual_km)).toBe(next.km);
    } finally { ctx.deps.tracker = original; }
  });
});

describe('who may join the ride room (F50)', () => {
  test('a passenger on board may; a no-show and a completed passenger may not', async () => {
    const sara = await connect(await ctx.userToken(SARA)); // booking 4 on R3: on board
    expect((await emitAck(sara, 'ride:join', { rideId: 3 })).ok).toBe(true);
    const nour = await connect(await ctx.userToken(NOUR)); // booking 13 on R3: no_show
    expect(await emitAck(nour, 'ride:join', { rideId: 3 })).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await emitAck(sara, 'ride:join', { rideId: 1 })).toEqual({ ok: false, error: 'FORBIDDEN' }); // booking 1 on R1: completed
    const cancelled = await setupRide(5 * 60 * MIN);
    const b = await addBooking(cancelled.rideId);
    await ctx.pool.query("UPDATE booking SET status = 'cancelled', cancelled_by = 'passenger', cancelled_at = ? WHERE id = ?", [ctx.clock.now(), b.bookingId]);
    const gone = await connect(await ctx.userToken(b.passengerId));
    expect(await emitAck(gone, 'ride:join', { rideId: cancelled.rideId })).toEqual({ ok: false, error: 'FORBIDDEN' });
  });
});

describe('the tracker itself', () => {
  const t0 = () => new Date(Math.floor(Date.now() / 1000) * 1000);
  let tracker;
  beforeEach(() => { tracker = createTracker({ pool: ctx.pool, logger: ctx.deps.logger, notifier: null }); });

  test('fixes every 10 s: nobody has a gap; a fix after 6 minutes puts the passengers on board in the gap; boarding again clears it', async () => {
    const now = t0();
    tracker.begin(3); // seed R3 is in progress; Sara (booking 4) is on board
    for (let i = 0; i < 3; i++) expect((await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + i * LAT_STEP }, new Date(now.getTime() + i * 10 * SEC))).ok).toBe(true);
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 10 * SEC))).toEqual({ gap: false });

    tracker.begin(3);
    await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 }, now);
    await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.96 }, new Date(now.getTime() + 6 * MIN)); // more than 5 minutes later
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 6 * MIN + SEC))).toEqual({ gap: true });
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 6 * MIN + SEC))).toEqual({ gap: false }); // the flag is used up

    await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.97 }, new Date(now.getTime() + 12 * MIN + 10 * SEC)); // a second gap
    tracker.onBoard(3, 4); // boarding starts the trip clean
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 12 * MIN + 12 * SEC))).toEqual({ gap: false });
  });

  test('a last fix older than 5 minutes at drop-off is a gap too; with nothing tracked it is a gap', async () => {
    const now = t0();
    expect(tracker.droppedOff(3, 4, now)).toEqual({ gap: true }); // no state at all
    tracker.begin(3);
    expect(tracker.droppedOff(3, 4, now)).toEqual({ gap: true }); // no fix yet
    await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 }, now);
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 5 * MIN))).toEqual({ gap: false }); // exactly 5 minutes: not more
    tracker.begin(3);
    await tracker.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 }, now);
    expect(tracker.droppedOff(3, 4, new Date(now.getTime() + 5 * MIN + SEC))).toEqual({ gap: true });
  });

  test('ensure after a restart: the distance continues from the database and every passenger on board is a gap (F44)', async () => {
    const saved = Number((await row('ride', 3)).actual_km ?? 0);
    expect(await tracker.ensure(ctx.pool, 3)).not.toBeNull();
    expect(tracker.kmFor(3)).toBe(Math.round(saved * 100) / 100);
    expect(tracker.droppedOff(3, 4, t0())).toEqual({ gap: true }); // Sara was on board during the restart
    expect(await tracker.ensure(ctx.pool, 4)).toBeNull(); // R4 has not started
    expect(await tracker.ensure(ctx.pool, 99999)).toBeNull();
  });

  test('a burst of fixes (a phone that reconnects) is handled one at a time: the throttle holds and nothing is counted twice', async () => {
    const now = t0();
    const shown = [];
    const tracker2 = createTracker({ pool: ctx.pool, logger: ctx.deps.logger, notifier: { dispatch: items => shown.push(...items) } });
    tracker2.begin(3);
    await tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 }, now);
    // three fixes sent together: 10 s later (0.5 km), then 1 s and 2 s after that one (too soon: throttled)
    const [a, b, c] = await Promise.all([
      tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + LAT_STEP }, new Date(now.getTime() + 10 * SEC)),
      tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + 2 * LAT_STEP }, new Date(now.getTime() + 11 * SEC)),
      tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + 3 * LAT_STEP }, new Date(now.getTime() + 12 * SEC)),
    ]);
    expect(a.ok && a.ignored).toBeFalsy();
    expect([b, c]).toEqual([{ ok: true, ignored: 'THROTTLED' }, { ok: true, ignored: 'THROTTLED' }]);
    expect(tracker2.kmFor(3)).toBeCloseTo(0.5, 1);
    expect(shown.filter(i => i.event === 'ride:location')).toHaveLength(2); // the first fix and the one that counted
    tracker2.end(3);
  });

  test('a GPS glitch far away adds nothing and is not shown; the next good fix counts from the last good point; a long silence is a gap, not a glitch', async () => {
    const now = t0();
    const shown = [];
    const tracker2 = createTracker({ pool: ctx.pool, logger: ctx.deps.logger, notifier: { dispatch: items => shown.push(...items) } });
    tracker2.begin(3);
    await tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 }, now);
    const glitch = await tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 32.4 }, new Date(now.getTime() + 10 * SEC)); // 50 km in 10 s
    expect(glitch).toEqual({ ok: true, ignored: 'IMPLAUSIBLE_JUMP' });
    expect(tracker2.kmFor(3)).toBe(0);
    expect(tracker2.lastLocation(3)).toMatchObject({ lat: 31.95 }); // the passengers never saw the car jump
    expect(shown).toHaveLength(1);

    const back = await tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + LAT_STEP }, new Date(now.getTime() + 20 * SEC)); // 0.5 km in 20 s
    expect(back.km).toBeCloseTo(0.5, 1);

    // 10 km after 10 minutes of silence is 60 km/h: a real move after a gap, so it counts and the people on board are marked as a gap
    tracker2.onBoard(3, 4);
    const far = await tracker2.handleFix({ rideId: 3, driverId: LAYLA, lng: 35.9, lat: 31.95 + LAT_STEP + 0.09 }, new Date(now.getTime() + 20 * SEC + 10 * MIN));
    expect(far.km).toBeCloseTo(10.5, 0);
    expect(tracker2.droppedOff(3, 4, new Date(now.getTime() + 20 * SEC + 10 * MIN + SEC))).toEqual({ gap: true });
    tracker2.end(3);
  });

  test('end forgets the ride', async () => {
    tracker.begin(3);
    tracker.end(3);
    expect(tracker.kmFor(3)).toBeNull();
    expect(tracker.lastLocation(3)).toBeNull();
  });
});
