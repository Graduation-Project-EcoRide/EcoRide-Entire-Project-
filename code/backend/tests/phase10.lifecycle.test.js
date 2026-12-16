// Phase 10: booking and ride lifecycle. Allowed events work, every forbidden event affects 0 rows.
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const walletRepo = require('../src/db/walletRepo');
const driverRepo = require('../src/db/driverRepo');
const userRepo = require('../src/db/userRepo');
const { BookingError } = bookingRepo;
const { parseChecks } = require('../scripts/run-checks');

const pool = createPool(config.db.testName);
// The concurrency tests commit rows and run jobs over the whole database, so the test database is rebuilt when this file finishes.
afterAll(async () => {
  await pool.end();
  const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, '..', 'scripts', 'reset-db.js'), 'ecoride_test', '--seed'], { cwd: require('path').join(__dirname, '..'), encoding: 'utf8' });
  if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
});
const checks = parseChecks(fs.readFileSync(path.resolve(__dirname, '..', '..', 'DataBase', 'checks.sql'), 'utf8'));

async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}
async function checksClean(c) {
  for (const ch of checks) expect({ check: ch.name, rows: (await c.query(ch.sql))[0] }).toEqual({ check: ch.name, rows: [] });
}

const LAYLA = 1, OMAR = 2, FINANCE = 3, D = 100;
const MIN = 60 * 1000, HOUR = 60 * MIN;
const DEP = new Date('2031-06-01T10:00:00Z');
const NOW = new Date('2031-06-01T09:00:00Z');
const at = (base, ms) => new Date(base.getTime() + ms);
const PICKUP = [35.9066, 31.964], DROPOFF = [35.873, 32.014];
const ROUTE = [PICKUP, [35.895, 31.99], [35.888, 32.019], DROPOFF];
const place = (address, coord) => ({ address, coord });
let n = 0;
const phone = () => '+96279' + String(9000000 + ++n).slice(-7);
const ref = () => `T10-${Date.now()}-${++n}`;
const north = ([lng, lat], m) => [lng, lat + m / 111320];

async function newUser(c, funds = '5.00') {
  const { id } = await userRepo.createInactive(c, { fullName: 'Lifecycle Test', phone: phone(), passwordHash: 'x'.repeat(60) });
  await userRepo.activate(c, id);
  if (funds) {
    const tx = await walletRepo.submitTopup(c, { userId: id, amountCents: Math.round(Number(funds) * 100), cliqReference: ref(), cliqTransferAt: NOW, proofPath: 'p.png', now: NOW });
    await walletRepo.approveTopup(c, tx, FINANCE, NOW);
  }
  return id;
}
async function newRide(c, { driver = LAYLA, seats = 3, departureAt = DEP, est = 40 } = {}) {
  if (driver === OMAR) await driverRepo.rejectVehicleChange(c, OMAR); // the seeded vehicle change would block ride creation
  const id = await rideRepo.create(c, { driverId: driver, start: place('Start', PICKUP), end: place('End', DROPOFF), routeCoords: ROUTE, stops: [], departureAt, estDurationMin: est, seats });
  expect(id).toEqual(expect.any(Number));
  return id;
}
const fixSeats = (c, rideId) => c.query(
  `UPDATE ride r SET seats_available = seats_total - (SELECT COUNT(*) FROM booking b WHERE b.ride_id = r.id AND b.status IN ('accepted','on_board','completed','no_show')),
          status = IF(status IN ('available','full'), IF(seats_total - (SELECT COUNT(*) FROM booking b WHERE b.ride_id = r.id AND b.status IN ('accepted','on_board','completed','no_show')) = 0, 'full', 'available'), status)
   WHERE r.id = ?`, [rideId]);

// A request through the real path: hold the deposit, then create the pending booking.
async function request(c, rideId, passengerId, over = {}) {
  expect(await walletRepo.hold(c, passengerId, D)).toBe(true);
  const id = await bookingRepo.createPending(c, { rideId, passengerId, pickup: place('Pickup', PICKUP), dropoff: place('Dropoff', DROPOFF), plannedKm: 6, paymentMethod: 'wallet', now: at(NOW, -MIN), ...over });
  expect(id).toEqual(expect.any(Number));
  return id;
}

// A booking placed directly in a given state (so the state does not depend on the code under test). Live states hold the deposit.
// 'accepted_arrived' is accepted + the passenger arrived 10 minutes before NOW.
async function bookingIn(c, state, { rideId, passengerId } = {}) {
  const ride = rideId || await newRide(c, { seats: 3 });
  const passenger = passengerId || await newUser(c);
  const status = state === 'accepted_arrived' ? 'accepted' : state;
  const arrived = state === 'accepted_arrived' ? at(NOW, -10 * MIN) : (state === 'on_board' || state === 'no_show') ? at(NOW, -20 * MIN) : null;
  const isCancelled = status === 'cancelled';
  const done = status === 'completed';
  const [r] = await c.query(
    `INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, requested_at, accepted_at,
                          cancelled_by, cancelled_at, arrived_at, arrived_point, km_at_pickup, completed_at, fare, payment_status)
     VALUES (?, ?, 'p', ST_GeomFromText('POINT(35.9066 31.964)', 4326, 'axis-order=long-lat'), 'd', ST_GeomFromText('POINT(35.873 32.014)', 4326, 'axis-order=long-lat'), 6, 'wallet', ?, ?, ?,
             ?, ?, ?, ${arrived ? "ST_GeomFromText('POINT(35.9066 31.964)', 4326, 'axis-order=long-lat')" : 'NULL'}, ?, ?, ?, ?)`,
    [ride, passenger, status, at(NOW, -2 * HOUR), ['pending', 'rejected', 'expired', 'cancelled'].includes(status) ? null : at(NOW, -HOUR),
     isCancelled ? 'passenger' : null, isCancelled ? at(NOW, -30 * MIN) : null, arrived, status === 'on_board' ? '0.00' : null, done ? at(NOW, -5 * MIN) : null, done ? '0.50' : null, done ? 'paid' : null]);
  if (['pending', 'accepted', 'on_board'].includes(status)) expect(await walletRepo.hold(c, passenger, D)).toBe(true);
  await fixSeats(c, ride);
  return { id: r.insertId, rideId: ride, passengerId: passenger };
}
const statusOf = async (c, id) => (await c.query('SELECT status FROM booking WHERE id = ?', [id]))[0][0].status;
const rideRow = async (c, id) => (await c.query('SELECT status, seats_total, seats_available FROM ride WHERE id = ?', [id]))[0][0];
const held = async (c, userId) => (await c.query('SELECT held_balance AS h FROM `user` WHERE id = ?', [userId]))[0][0].h;

// ---------------------------------------------------------------------------------------------------------------------
describe('booking transitions: every event against every state', () => {
  const STATES = ['pending', 'accepted', 'accepted_arrived', 'rejected', 'expired', 'cancelled', 'on_board', 'no_show', 'completed'];
  const asRows = fn => async (c, id) => { try { return await fn(c, id); } catch (e) { if (e instanceof BookingError) return 0; throw e; } };
  const EVENTS = [
    ['accept', ['pending'], asRows(async (c, id) => { await bookingRepo.accept(c, id, NOW); return 1; })],
    ['reject', ['pending'], (c, id) => bookingRepo.reject(c, id, 'DRIVER_DECLINED', NOW)],
    ['cancelPending', ['pending'], (c, id) => bookingRepo.cancelPending(c, id, 'passenger', 'CHANGED_MIND', NOW)],
    ['cancelAccepted', ['accepted', 'accepted_arrived'], (c, id) => bookingRepo.cancelAccepted(c, id, 'passenger', 'LATE', NOW)],
    ['markArrived', ['accepted'], (c, id) => bookingRepo.markArrived(c, id, PICKUP, NOW)],
    ['markOnBoard', ['accepted_arrived'], (c, id) => bookingRepo.markOnBoard(c, id, '0.00')],
    ['markNoShow', ['accepted_arrived'], (c, id) => bookingRepo.markNoShow(c, id, NOW)],
    ['markDroppedOff', ['on_board'], (c, id) => bookingRepo.markDroppedOff(c, id, { kmAtDropoff: '5.00', fareCents: 50, now: NOW })],
  ];
  const cases = EVENTS.flatMap(([name, allowed, run]) => STATES.map(state => [name, state, allowed.includes(state), run]));

  test.each(cases)('%s from %s is %s', (name, state, allowed, run) => t(async c => {
    const b = await bookingIn(c, state);
    const before = await statusOf(c, b.id);
    const affected = await run(c, b.id);
    expect(affected).toBe(allowed ? 1 : 0);
    if (!allowed) expect(await statusOf(c, b.id)).toBe(before); // a forbidden event changes nothing (the status after an allowed event is checked in the next test)
  }));

  test('the resulting status of each allowed event', () => t(async c => {
    const expectStatus = async (state, run, status) => { const b = await bookingIn(c, state); await run(c, b.id); expect(await statusOf(c, b.id)).toBe(status); };
    await expectStatus('pending', (c2, id) => bookingRepo.accept(c2, id, NOW), 'accepted');
    await expectStatus('pending', (c2, id) => bookingRepo.reject(c2, id, 'X', NOW), 'rejected');
    await expectStatus('pending', (c2, id) => bookingRepo.cancelPending(c2, id, 'driver', 'X', NOW), 'cancelled');
    await expectStatus('accepted', (c2, id) => bookingRepo.cancelAccepted(c2, id, 'passenger', 'X', NOW), 'cancelled');
    await expectStatus('accepted', (c2, id) => bookingRepo.markArrived(c2, id, PICKUP, NOW), 'accepted'); // arrival does not change the status
    await expectStatus('accepted_arrived', (c2, id) => bookingRepo.markOnBoard(c2, id, '0.00'), 'on_board');
    await expectStatus('accepted_arrived', (c2, id) => bookingRepo.markNoShow(c2, id, NOW), 'no_show');
    await expectStatus('on_board', (c2, id) => bookingRepo.markDroppedOff(c2, id, { kmAtDropoff: '5.00', fareCents: 50, now: NOW }), 'completed');
  }));
});

describe('ride transitions: every event against every state', () => {
  const STATES = ['available', 'full', 'in_progress', 'completed', 'cancelled', 'expired'];
  async function rideIn(c, state) {
    const seats = state === 'full' ? 1 : 2;
    const ride = await newRide(c, { seats });
    await bookingIn(c, 'accepted', { rideId: ride }); // start needs an accepted booking
    if (state === 'in_progress') await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [DEP, ride]);
    if (state === 'completed') await c.query("UPDATE ride SET status = 'completed', started_at = ?, ended_at = ?, ended_by = 'driver', actual_km = 5 WHERE id = ?", [DEP, at(DEP, 30 * MIN), ride]);
    if (state === 'cancelled') await c.query("UPDATE ride SET status = 'cancelled', cancelled_by = 'driver', cancelled_at = ? WHERE id = ?", [at(DEP, -30 * HOUR), ride]);
    if (state === 'expired') await c.query("UPDATE ride SET status = 'expired' WHERE id = ?", [ride]);
    expect((await rideRow(c, ride)).status).toBe(state);
    return ride;
  }
  const EVENTS = [
    ['start', ['available', 'full'], (c, id) => rideRepo.start(c, id, DEP)],
    ['end', ['in_progress'], (c, id) => rideRepo.end(c, id, 'driver', '5.00', at(DEP, 30 * MIN))],
    ['updateActualKm', ['in_progress'], (c, id) => rideRepo.updateActualKm(c, id, '2.50')],
    ['cancel', ['available', 'full'], (c, id) => rideRepo.cancel(c, id, 'driver', 'Vehicle problem', NOW)],
    ['increaseSeats', ['available', 'full'], (c, id) => rideRepo.increaseSeats(c, id, 5)],
    ['expireUnstarted', ['available', 'full'], async (c, id) => (await rideRepo.expireUnstarted(c, at(DEP, 31 * MIN))).includes(id) ? 1 : 0],
  ];
  const cases = EVENTS.flatMap(([name, allowed, run]) => STATES.map(state => [name, state, allowed.includes(state), run]));

  test.each(cases)('%s from %s is %s', (name, state, allowed, run) => t(async c => {
    const id = await rideIn(c, state);
    const before = await rideRow(c, id);
    expect(await run(c, id)).toBe(allowed ? 1 : 0);
    if (!allowed) expect(await rideRow(c, id)).toEqual(before);
  }));

  test('the resulting ride status and fields of each allowed event', () => t(async c => {
    let id = await rideIn(c, 'available'); await rideRepo.start(c, id, DEP);
    expect(await rideRepo.findById(c, id)).toMatchObject({ status: 'in_progress', started_at: DEP });
    await rideRepo.updateActualKm(c, id, '4.20');
    await rideRepo.end(c, id, 'system', null, at(DEP, 50 * MIN)); // keeps the live km reading
    expect(await rideRepo.findById(c, id)).toMatchObject({ status: 'completed', ended_by: 'system', actual_km: '4.20', ended_at: at(DEP, 50 * MIN) });
    id = await rideIn(c, 'full'); await rideRepo.cancel(c, id, 'support', 'Admin decision', NOW);
    expect(await rideRepo.findById(c, id)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', cancel_reason: 'Admin decision', cancelled_at: NOW });
    id = await rideIn(c, 'available'); await rideRepo.expireUnstarted(c, at(DEP, 31 * MIN));
    expect((await rideRow(c, id)).status).toBe('expired');
  }));
});

describe('time and distance boundaries', () => {
  test('start works from 15 minutes before to 30 minutes after departure, not outside', () => t(async c => {
    const ride = await newRide(c); await bookingIn(c, 'accepted', { rideId: ride });
    const tryAt = ms => rideRepo.start(c, ride, at(DEP, ms));
    expect(await tryAt(-16 * MIN)).toBe(0);
    expect(await tryAt(31 * MIN)).toBe(0); // departure + 31 minutes
    expect(await tryAt(30 * MIN + 1000)).toBe(0);
    expect(await tryAt(30 * MIN)).toBe(1); // inclusive
    expect((await rideRow(c, ride)).status).toBe('in_progress');
    const ride2 = await newRide(c); await bookingIn(c, 'accepted', { rideId: ride2 });
    expect(await rideRepo.start(c, ride2, at(DEP, -15 * MIN))).toBe(1); // inclusive
  }));

  test('a ride with no accepted booking cannot start (a pending request is not enough)', () => t(async c => {
    const ride = await newRide(c);
    expect(await rideRepo.start(c, ride, DEP)).toBe(0);
    await request(c, ride, await newUser(c));
    expect(await rideRepo.start(c, ride, DEP)).toBe(0);
  }));

  test('no-show 9 minutes after arrival affects 0 rows; 10 minutes works', () => t(async c => {
    const b = await bookingIn(c, 'accepted_arrived'); // arrived at NOW - 10 min
    expect(await bookingRepo.markNoShow(c, b.id, at(NOW, -MIN))).toBe(0); // 9 minutes after arrival
    expect(await bookingRepo.markNoShow(c, b.id, at(NOW, -1000))).toBe(0); // 9 min 59 s
    expect(await bookingRepo.markNoShow(c, b.id, NOW)).toBe(1); // exactly 10 minutes
  }));

  test('a no-show needs an arrival: an accepted booking that never arrived cannot be marked', () => t(async c => {
    const b = await bookingIn(c, 'accepted');
    expect(await bookingRepo.markNoShow(c, b.id, at(NOW, 5 * HOUR))).toBe(0);
  }));

  test('arrived at 149 m works, at 151 m it does not; the arrival time is recorded once', () => t(async c => {
    const near = await bookingIn(c, 'accepted'), far = await bookingIn(c, 'accepted');
    expect(await bookingRepo.markArrived(c, far.id, north(PICKUP, 151), NOW)).toBe(0);
    expect(await bookingRepo.markArrived(c, near.id, north(PICKUP, 149), NOW)).toBe(1);
    const b = await bookingRepo.findById(c, near.id);
    expect(b.arrived_at).toEqual(NOW);
    expect(b.arrived[0]).toBeCloseTo(PICKUP[0], 6);
    expect(b.arrived[1]).toBeCloseTo(north(PICKUP, 149)[1], 6);
    expect(await bookingRepo.markArrived(c, near.id, PICKUP, at(NOW, 5 * MIN))).toBe(0); // a second mark does not move the time
    expect((await bookingRepo.findById(c, near.id)).arrived_at).toEqual(NOW);
    expect((await bookingRepo.findById(c, far.id)).arrived).toBeNull();
  }));

  test('on board needs an arrival and records the kilometre reading', () => t(async c => {
    const b = await bookingIn(c, 'accepted');
    expect(await bookingRepo.markOnBoard(c, b.id, '1.50')).toBe(0); // has not arrived
    await bookingRepo.markArrived(c, b.id, PICKUP, NOW);
    expect(await bookingRepo.markOnBoard(c, b.id, '1.50')).toBe(1);
    expect((await bookingRepo.findById(c, b.id))).toMatchObject({ status: 'on_board', km_at_pickup: '1.50' });
  }));

  test('on board while pending affects 0 rows', () => t(async c => {
    const b = await bookingIn(c, 'pending');
    expect(await bookingRepo.markOnBoard(c, b.id, '0.00')).toBe(0);
    expect(await statusOf(c, b.id)).toBe('pending');
  }));

  test('drop-off writes status, time, fare and unpaid together; km_at_dropoff may be NULL; a lower km is refused', () => t(async c => {
    const a = await bookingIn(c, 'on_board'), b = await bookingIn(c, 'on_board'), bad = await bookingIn(c, 'on_board');
    expect(await bookingRepo.markDroppedOff(c, a.id, { kmAtDropoff: '5.25', fareCents: 85, now: NOW })).toBe(1);
    expect(await bookingRepo.findById(c, a.id)).toMatchObject({ status: 'completed', km_at_dropoff: '5.25', fare: '0.85', payment_status: 'unpaid', completed_at: NOW });
    expect(await bookingRepo.markDroppedOff(c, b.id, { kmAtDropoff: null, fareCents: 25, now: NOW })).toBe(1);
    expect((await bookingRepo.findById(c, b.id)).km_at_dropoff).toBeNull();
    await expect(bookingRepo.markDroppedOff(c, bad.id, { kmAtDropoff: '-1.00', fareCents: 25, now: NOW })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_booking_km' });
    await expect(bookingRepo.markDroppedOff(c, bad.id, { fareCents: -5, now: NOW })).rejects.toThrow(RangeError);
    await expect(bookingRepo.markDroppedOff(c, bad.id, { fareCents: 1.5, now: NOW })).rejects.toThrow(RangeError);
    expect(await statusOf(c, bad.id)).toBe('on_board');
  }));

  test('actual km only goes forward while the ride is in progress', () => t(async c => {
    const ride = await newRide(c); await bookingIn(c, 'accepted', { rideId: ride });
    expect(await rideRepo.updateActualKm(c, ride, '1.00')).toBe(0); // not started
    await rideRepo.start(c, ride, DEP);
    expect(await rideRepo.updateActualKm(c, ride, '2.00')).toBe(1);
    expect(await rideRepo.updateActualKm(c, ride, '1.50')).toBe(0); // a lower reading is refused
    expect(await rideRepo.updateActualKm(c, ride, '2.00')).toBe(1); // the same value is fine
    expect((await rideRepo.findById(c, ride)).actual_km).toBe('2.00');
  }));

  test('ending needs a distance: none given and none recorded is refused by the CHECK', () => t(async c => {
    const ride = await newRide(c); await bookingIn(c, 'accepted', { rideId: ride });
    await rideRepo.start(c, ride, DEP);
    await expect(rideRepo.end(c, ride, 'driver', null, at(DEP, MIN))).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_ride_completed' });
    expect((await rideRow(c, ride)).status).toBe('in_progress');
    await expect(rideRepo.end(c, ride, 'robot', '3.00', at(DEP, MIN))).rejects.toThrow(RangeError);
    await expect(rideRepo.cancel(c, ride, 'passenger', 'x', NOW)).rejects.toThrow(RangeError);
  }));

  test('expireUnstarted only expires rides more than 30 minutes past departure', () => t(async c => {
    const ride = await newRide(c);
    expect(await rideRepo.expireUnstarted(c, at(DEP, 30 * MIN))).not.toContain(ride); // exactly 30 minutes: still startable
    expect(await rideRepo.expireUnstarted(c, at(DEP, 30 * MIN + 1000))).toContain(ride);
    expect((await rideRow(c, ride)).status).toBe('expired');
    expect(await rideRepo.expireUnstarted(c, at(DEP, 5 * HOUR))).not.toContain(ride); // already expired
  }));
});

describe('request, accept and the deposit hold', () => {
  test('createPending stores the points in [lng, lat] order and the 2-decimal distance', () => t(async c => {
    const p = await newUser(c);
    const id = await request(c, await newRide(c), p, { plannedKm: 6.5, paymentMethod: 'cash' });
    expect(await bookingRepo.findById(c, id)).toMatchObject({ status: 'pending', planned_km: '6.50', payment_method: 'cash', passenger_id: p, pickup_address: 'Pickup', accepted_at: null, arrived: null });
    const b = await bookingRepo.findById(c, id);
    expect(b.pickup[0]).toBeCloseTo(PICKUP[0], 9);
    expect(b.dropoff[1]).toBeCloseTo(DROPOFF[1], 9);
    expect(b.requested_at).toEqual(at(NOW, -MIN));
    await checksClean(c);
  }));

  test('createPending returns null for an unavailable ride or the driver\'s own ride, and gives CONFLICT for a second live request', () => t(async c => {
    const ride = await newRide(c, { seats: 1 });
    const p = await newUser(c);
    await request(c, ride, p);
    expect(await walletRepo.hold(c, p, D)).toBe(true);
    await expect(bookingRepo.createPending(c, { rideId: ride, passengerId: p, pickup: place('a', PICKUP), dropoff: place('b', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW }))
      .rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_booking_live' });
    const full = await newRide(c, { seats: 1 });
    await bookingIn(c, 'accepted', { rideId: full });
    expect((await rideRow(c, full)).status).toBe('full');
    expect(await bookingRepo.createPending(c, { rideId: full, passengerId: p, pickup: place('a', PICKUP), dropoff: place('b', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW })).toBeNull();
    expect(await bookingRepo.createPending(c, { rideId: ride, passengerId: LAYLA, pickup: place('a', PICKUP), dropoff: place('b', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW })).toBeNull(); // her own ride
    expect(await bookingRepo.createPending(c, { rideId: 999999, passengerId: p, pickup: place('a', PICKUP), dropoff: place('b', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW })).toBeNull();
    await expect(bookingRepo.createPending(c, { rideId: ride, passengerId: p, pickup: { coord: PICKUP }, dropoff: place('b', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW })).rejects.toThrow(TypeError);
  }));

  test('a cancelled earlier request does not block a new one on the same ride (the live-booking key frees up)', () => t(async c => {
    const ride = await newRide(c); const p = await newUser(c);
    const first = await request(c, ride, p);
    expect(await bookingRepo.cancelPending(c, first, 'passenger', 'CHANGED_MIND', NOW)).toBe(1);
    const second = await request(c, ride, p);
    expect(second).not.toBe(first);
    await checksClean(c);
  }));

  test('counts of pending requests by passenger and by ride', () => t(async c => {
    const r1 = await newRide(c), r2 = await newRide(c); const p = await newUser(c, '9.00'), q = await newUser(c);
    await request(c, r1, p); await request(c, r2, p); await request(c, r1, q);
    expect(await bookingRepo.countPendingByPassenger(c, p)).toBe(2);
    expect(await bookingRepo.countPendingByRide(c, r1)).toBe(2);
    expect(await bookingRepo.countPendingByRide(c, r2)).toBe(1);
    await bookingRepo.accept(c, await bookingRepo.listForRide(c, r2).then(l => l[0].id), NOW);
    expect(await bookingRepo.countPendingByRide(c, r2)).toBe(0);
    expect(await bookingRepo.countPendingByPassenger(c, 999999)).toBe(0);
  }));

  test('accepting takes a seat and keeps the hold (it becomes the deposit)', () => t(async c => {
    const ride = await newRide(c, { seats: 3 }); const p = await newUser(c);
    const id = await request(c, ride, p);
    const res = await bookingRepo.accept(c, id, NOW);
    expect(res).toEqual({ rideId: ride, rideFull: false, rejectedIds: [], cancelledIds: [] });
    expect(await rideRow(c, ride)).toMatchObject({ status: 'available', seats_available: 2 });
    expect(await bookingRepo.findById(c, id)).toMatchObject({ status: 'accepted', accepted_at: NOW });
    expect(await held(c, p)).toBe('1.00');
    await checksClean(c);
  }));

  test('accepting the last seat makes the ride full, auto-rejects the rest and releases their holds; checks.sql passes', () => t(async c => {
    const ride = await newRide(c, { seats: 1 });
    const [a, b, d] = [await newUser(c), await newUser(c), await newUser(c)];
    const [ba, bb, bd] = [await request(c, ride, a), await request(c, ride, b), await request(c, ride, d)];
    const res = await bookingRepo.accept(c, bb, NOW);
    expect(res).toMatchObject({ rideFull: true, rejectedIds: [ba, bd] });
    expect(await rideRow(c, ride)).toEqual({ status: 'full', seats_total: 1, seats_available: 0 });
    expect(await bookingRepo.findById(c, ba)).toMatchObject({ status: 'rejected', reason_code: 'RIDE_FULL' });
    expect(await bookingRepo.findById(c, bd)).toMatchObject({ status: 'rejected', reason_code: 'RIDE_FULL' });
    expect([await held(c, a), await held(c, b), await held(c, d)]).toEqual(['0.00', '1.00', '0.00']); // only the accepted one still holds
    await checksClean(c);
  }));

  test('accepting when the ride is already full gives RIDE_FULL, and a non-pending booking gives NOT_PENDING', () => t(async c => {
    const ride = await newRide(c, { seats: 1 });
    const a = await newUser(c);
    const first = await request(c, ride, a);
    await bookingRepo.accept(c, first, NOW);
    const stale = await bookingIn(c, 'pending', { rideId: ride }); // a pending request that somehow survived on the full ride
    await expect(bookingRepo.accept(c, stale.id, NOW)).rejects.toMatchObject({ name: 'BookingError', code: 'RIDE_FULL' });
    const ride2 = await newRide(c);
    const done = await bookingIn(c, 'cancelled', { rideId: ride2 });
    await expect(bookingRepo.accept(c, done.id, NOW)).rejects.toMatchObject({ code: 'NOT_PENDING' });
    await expect(bookingRepo.accept(c, first, NOW)).rejects.toMatchObject({ code: 'RIDE_FULL' }); // the ride is full, so that is reported first
    await expect(bookingRepo.accept(c, 999999, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await statusOf(c, stale.id)).toBe('pending'); // a failed accept changes nothing
  }));

  test('accepting cancels the passenger\'s other pending requests that overlap in time (OVERLAP_ACCEPTED), and releases their holds', () => t(async c => {
    const p = await newUser(c, '9.00');
    const r1 = await newRide(c, { departureAt: DEP, est: 40 });
    const overlapping = await newRide(c, { driver: OMAR, departureAt: at(DEP, 30 * MIN), est: 40 }); // starts inside r1's busy window
    const later = await newRide(c, { driver: OMAR, departureAt: at(DEP, 4 * HOUR), est: 40 }); // does not overlap
    const touching = await newRide(c, { driver: OMAR, departureAt: at(DEP, 70 * MIN), est: 40 }); // r1 ends (est + 30) at DEP + 70 min: touching ends do not overlap
    const [b1, bOver, bLater, bTouch] = [await request(c, r1, p), await request(c, overlapping, p), await request(c, later, p), await request(c, touching, p)];
    expect(await held(c, p)).toBe('4.00');
    const res = await bookingRepo.accept(c, b1, NOW);
    expect(res.cancelledIds).toEqual([bOver]);
    expect(await bookingRepo.findById(c, bOver)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'OVERLAP_ACCEPTED', cancelled_at: NOW });
    expect(await statusOf(c, bLater)).toBe('pending');
    expect(await statusOf(c, bTouch)).toBe('pending');
    expect(await held(c, p)).toBe('3.00'); // accepted + two other pending
    await checksClean(c);
  }));

  test('reject releases the hold and records the reason; cancelPending records who and why', () => t(async c => {
    const ride = await newRide(c); const [a, b] = [await newUser(c), await newUser(c)];
    const [ba, bb] = [await request(c, ride, a), await request(c, ride, b)];
    expect(await bookingRepo.reject(c, ba, 'DRIVER_DECLINED', NOW)).toBe(1);
    expect(await bookingRepo.findById(c, ba)).toMatchObject({ status: 'rejected', reason_code: 'DRIVER_DECLINED' });
    expect(await held(c, a)).toBe('0.00');
    expect(await bookingRepo.cancelPending(c, bb, 'support', 'ADMIN_DECISION', NOW)).toBe(1);
    expect(await bookingRepo.findById(c, bb)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', reason_code: 'ADMIN_DECISION', cancelled_at: NOW });
    expect(await held(c, b)).toBe('0.00');
    expect(await bookingRepo.reject(c, ba, 'again', NOW)).toBe(0); // a second time changes nothing and releases nothing
    expect(await held(c, a)).toBe('0.00');
    await expect(bookingRepo.cancelPending(c, bb, 'nobody', 'x', NOW)).rejects.toThrow(RangeError);
    await checksClean(c);
  }));

  test('cancelAccepted gives the seat back, makes a full ride available again, and leaves the deposit for the service to settle', () => t(async c => {
    const ride = await newRide(c, { seats: 1 }); const p = await newUser(c);
    const id = await request(c, ride, p);
    await bookingRepo.accept(c, id, NOW);
    expect(await rideRow(c, ride)).toEqual({ status: 'full', seats_total: 1, seats_available: 0 });
    expect(await bookingRepo.cancelAccepted(c, id, 'passenger', 'FREE_CANCEL', at(NOW, 10 * MIN))).toBe(1);
    expect(await rideRow(c, ride)).toEqual({ status: 'available', seats_total: 1, seats_available: 1 });
    expect(await bookingRepo.findById(c, id)).toMatchObject({ status: 'cancelled', cancelled_by: 'passenger', reason_code: 'FREE_CANCEL' });
    expect(await held(c, p)).toBe('1.00'); // untouched: a free cancellation releases it through walletRepo
    await walletRepo.release(c, p, D);
    await checksClean(c);
    expect(await bookingRepo.cancelAccepted(c, 999999, 'passenger', 'x', NOW)).toBe(0);
  }));

  test('cancelAccepted on a ride in progress still returns the seat and keeps the ride in progress', () => t(async c => {
    const ride = await newRide(c, { seats: 2 });
    const a = await bookingIn(c, 'accepted', { rideId: ride }); await bookingIn(c, 'accepted', { rideId: ride });
    await rideRepo.start(c, ride, DEP);
    expect(await bookingRepo.cancelAccepted(c, a.id, 'driver', 'REMOVED', at(DEP, 20 * MIN))).toBe(1);
    expect(await rideRow(c, ride)).toEqual({ status: 'in_progress', seats_total: 2, seats_available: 1 });
  }));
});

describe('expiry of pending requests', () => {
  test('a request expires at exactly 12 hours, not one second earlier', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const p = await newUser(c);
    const id = await request(c, ride, p, { now: new Date('2031-06-01T00:00:00Z') });
    expect(await bookingRepo.expirePending(c, new Date('2031-06-01T11:59:59Z'))).not.toContain(id);
    expect(await held(c, p)).toBe('1.00');
    expect(await bookingRepo.expirePending(c, new Date('2031-06-01T12:00:00Z'))).toContain(id);
    expect(await statusOf(c, id)).toBe('expired');
    expect(await held(c, p)).toBe('0.00');
    await checksClean(c);
  }));

  test('a request expires at exactly departure - 30 minutes, not one second earlier', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-01T10:00:00Z') });
    const p = await newUser(c);
    const id = await request(c, ride, p, { now: new Date('2031-06-01T09:00:00Z') });
    expect(await bookingRepo.expirePending(c, new Date('2031-06-01T09:29:59Z'))).not.toContain(id);
    expect(await bookingRepo.expirePending(c, new Date('2031-06-01T09:30:00Z'))).toContain(id);
    expect(await statusOf(c, id)).toBe('expired');
    expect(await held(c, p)).toBe('0.00');
    await checksClean(c);
  }));

  test('only pending requests expire, each hold is released once, and a second run finds nothing', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-01T10:00:00Z'), seats: 3 });
    const [a, b] = [await newUser(c), await newUser(c)];
    const pending = await request(c, ride, a, { now: new Date('2031-06-01T08:00:00Z') });
    const accepted = await request(c, ride, b, { now: new Date('2031-06-01T08:00:00Z') });
    await bookingRepo.accept(c, accepted, new Date('2031-06-01T08:05:00Z'));
    const later = new Date('2031-06-01T09:45:00Z');
    expect(await bookingRepo.expirePending(c, later)).toEqual(expect.arrayContaining([pending]));
    expect(await statusOf(c, accepted)).toBe('accepted'); // untouched
    expect(await held(c, b)).toBe('1.00');
    expect(await bookingRepo.expirePending(c, later)).not.toContain(pending);
    expect(await held(c, a)).toBe('0.00');
    await checksClean(c);
  }));
});

describe('late cancellations by a driver (FR18)', () => {
  test('the seeded late ride cancellation counts once, and its bookings are not counted again', () => t(async c => {
    const r = await bookingRepo.lateCancellationsByDriver(c, OMAR, new Date('2026-11-01T00:00:00Z'));
    expect(r).toEqual({ rideIds: [6], bookingIds: [], expiredRideIds: [], count: 1 }); // R6 cancelled 6 h before departure; bookings 9 and 10 belong to it
    expect((await bookingRepo.lateCancellationsByDriver(c, OMAR, new Date('2026-11-11T00:00:00Z'))).count).toBe(0);
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2026-01-01T00:00:00Z'))).count).toBe(0);
  }));

  test('a ride cancelled 12 hours or more before departure is not late; less than 12 hours is', () => t(async c => {
    const early = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const exact = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const late = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    await rideRepo.cancel(c, early, 'driver', 'x', new Date('2031-06-09T09:00:00Z')); // 25 h before
    await rideRepo.cancel(c, exact, 'driver', 'x', new Date('2031-06-09T22:00:00Z')); // exactly 12 h before: not later than the limit
    await rideRepo.cancel(c, late, 'driver', 'x', new Date('2031-06-09T22:00:01Z')); // 11 h 59 min 59 s before
    const r = await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'));
    expect(r.rideIds).toEqual([late]);
    const bySupport = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    await rideRepo.cancel(c, bySupport, 'support', 'x', new Date('2031-06-10T09:00:00Z'));
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'))).rideIds).toEqual([late]); // support cancellations never count against the driver
  }));

  test('a driver removing an accepted passenger counts only after the first 10 minutes', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z'), seats: 3 });
    const [a, b, d] = [await newUser(c), await newUser(c), await newUser(c)];
    const accepted = new Date('2031-06-05T10:00:00Z');
    const ids = [];
    for (const p of [a, b, d]) { const id = await request(c, ride, p); await bookingRepo.accept(c, id, accepted); ids.push(id); }
    await bookingRepo.cancelAccepted(c, ids[0], 'driver', 'REMOVED', new Date('2031-06-05T10:09:59Z')); // within 10 minutes: free
    await bookingRepo.cancelAccepted(c, ids[1], 'driver', 'REMOVED', new Date('2031-06-05T10:10:00Z')); // exactly 10 minutes: free
    await bookingRepo.cancelAccepted(c, ids[2], 'driver', 'REMOVED', new Date('2031-06-05T10:10:01Z')); // late
    const r = await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'));
    expect(r).toEqual({ rideIds: [], bookingIds: [ids[2]], expiredRideIds: [], count: 1 });
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-06T00:00:00Z'))).count).toBe(0); // the 'since' limit applies
  }));

  test('late removals made BEFORE the ride was cancelled still count; the bookings cancelled with the ride do not count again', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z'), seats: 3 });
    const [a, b, d] = [await newUser(c), await newUser(c), await newUser(c)];
    const accepted = new Date('2031-06-05T10:00:00Z');
    const ids = [];
    for (const p of [a, b, d]) { const id = await request(c, ride, p); await bookingRepo.accept(c, id, accepted); ids.push(id); }
    await bookingRepo.cancelAccepted(c, ids[0], 'driver', 'VEHICLE_PROBLEM', new Date('2031-06-09T20:00:00Z')); // a late removal (more than 10 minutes after accepting)
    await bookingRepo.cancelAccepted(c, ids[1], 'driver', 'EMERGENCY', new Date('2031-06-09T20:30:00Z')); // another one
    await rideRepo.cancel(c, ride, 'driver', 'SCHEDULE_CHANGE', new Date('2031-06-09T21:00:00Z')); // then the whole ride, 13 hours before departure: free (not a late cancellation itself)
    const early = await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'));
    expect(early).toEqual({ rideIds: [], bookingIds: ids.slice(0, 2), expiredRideIds: [], count: 2 }); // the two removals; the ride was cancelled 13 h ahead: free
    await bookingRepo.cancelAccepted(c, ids[2], 'driver', 'DRIVER_CANCELLED_RIDE', new Date('2031-06-09T21:00:00Z')); // what cancelling the ride does to the last booking
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'))).count).toBe(2); // not counted again
  }));

  test('two late removals and then a late ride cancellation are three late cancellations', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z'), seats: 3 });
    const [a, b] = [await newUser(c), await newUser(c)];
    const ids = [];
    for (const p of [a, b]) { const id = await request(c, ride, p); await bookingRepo.accept(c, id, new Date('2031-06-09T10:00:00Z')); ids.push(id); }
    await bookingRepo.cancelAccepted(c, ids[0], 'driver', 'VEHICLE_PROBLEM', new Date('2031-06-09T23:00:00Z'));
    await bookingRepo.cancelAccepted(c, ids[1], 'driver', 'EMERGENCY', new Date('2031-06-09T23:10:00Z'));
    await rideRepo.cancel(c, ride, 'driver', 'SCHEDULE_CHANGE', new Date('2031-06-09T23:30:00Z')); // 10.5 h before departure: late
    const r = await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'));
    expect(r).toEqual({ rideIds: [ride], bookingIds: ids, expiredRideIds: [], count: 3 }); // the flag threshold (3) is reached
  }));

  test('FR16 exception 1: a ride that expired under accepted passengers counts as one late cancellation; with no accepted passengers it does not', () => t(async c => {
    const since = new Date('2031-05-01T00:00:00Z');
    const withPassengers = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z'), seats: 3 });
    const [a, b] = [await newUser(c), await newUser(c)];
    const ids = [];
    for (const p of [a, b]) { const id = await request(c, withPassengers, p); await bookingRepo.accept(c, id, new Date('2031-06-05T10:00:00Z')); ids.push(id); }
    const noPassengers = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const onlyPending = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const pendingId = await request(c, onlyPending, await newUser(c));
    const expiredAt = new Date('2031-06-10T10:31:00Z');
    for (const ride of [withPassengers, noPassengers, onlyPending]) await rideRepo.expireOne(c, ride, expiredAt);
    for (const id of ids) await bookingRepo.cancelAccepted(c, id, 'system', 'RIDE_EXPIRED', expiredAt); // what the expiry job does
    await bookingRepo.cancelPending(c, pendingId, 'system', 'RIDE_EXPIRED', expiredAt);
    const r = await bookingRepo.lateCancellationsByDriver(c, LAYLA, since);
    expect(r).toEqual({ rideIds: [], bookingIds: [], expiredRideIds: [withPassengers], count: 1 }); // once, although it had two passengers
    expect(await bookingRepo.driversWithDriverCancellationsSince(c, since)).toEqual([LAYLA]);
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-11T00:00:00Z'))).count).toBe(0); // the 'since' limit applies
    expect((await bookingRepo.lateCancellationsByDriver(c, OMAR, since)).count).toBe(0);
  }));

  test('a passenger cancelling is never counted against the driver', () => t(async c => {
    const ride = await newRide(c, { departureAt: new Date('2031-06-10T10:00:00Z') });
    const p = await newUser(c); const id = await request(c, ride, p);
    await bookingRepo.accept(c, id, new Date('2031-06-05T10:00:00Z'));
    await bookingRepo.cancelAccepted(c, id, 'passenger', 'LATE', new Date('2031-06-09T10:00:00Z'));
    expect((await bookingRepo.lateCancellationsByDriver(c, LAYLA, new Date('2031-06-01T00:00:00Z'))).count).toBe(0);
  }));
});

describe('reading', () => {
  test('listForRide and listForPassenger on the seed data', () => t(async c => {
    const r4 = await bookingRepo.listForRide(c, 4);
    expect(r4.map(b => [b.id, b.status, b.full_name])).toEqual([[5, 'accepted', 'Khaled Mansour'], [6, 'pending', 'Nour Saleh']]);
    expect((await bookingRepo.listForRide(c, 4, { statuses: ['pending'] })).map(b => b.id)).toEqual([6]);
    const sara = await bookingRepo.listForPassenger(c, 3);
    expect(sara.map(b => b.id)).toEqual([7, 4, 9, 1]); // newest request first
    expect((await bookingRepo.listForPassenger(c, 3, { statuses: ['completed'] })).map(b => b.id)).toEqual([1]);
    expect((await bookingRepo.listForPassenger(c, 3, { limit: 1, offset: 1 })).map(b => b.id)).toEqual([4]);
    expect(await bookingRepo.findById(c, 999999)).toBeNull();
    const b13 = await bookingRepo.findById(c, 13);
    expect(b13.status).toBe('no_show');
    expect(b13.arrived).toHaveLength(2);
  }));
});

describe('concurrency: two drivers\' accepts cannot take the last seat twice', () => {
  // Committed rows (the roadmap asks for real parallel connections). Everything is deleted again, in foreign-key order.
  async function setup(ridesSeats) {
    const ids = { users: [], rides: [], bookings: [] };
    const mk = async () => {
      const [r] = await pool.query("INSERT INTO `user` (full_name, phone, password_hash, status, wallet_balance, held_balance) VALUES ('Race Test', ?, ?, 'active', 5.00, 1.00)", [phone(), 'x'.repeat(60)]);
      ids.users.push(r.insertId); return r.insertId;
    };
    const rideId = await rideRepo.create(pool, { driverId: LAYLA, start: place('A', PICKUP), end: place('B', DROPOFF), routeCoords: ROUTE, stops: [], departureAt: new Date('2032-01-01T10:00:00Z'), estDurationMin: 30, seats: ridesSeats });
    ids.rides.push(rideId);
    const passengers = [await mk(), await mk(), await mk()];
    for (const p of passengers) ids.bookings.push(await bookingRepo.createPending(pool, { rideId, passengerId: p, pickup: place('p', PICKUP), dropoff: place('d', DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW }));
    return { ...ids, rideId, passengers };
  }
  async function cleanup(ids) {
    await pool.query('DELETE FROM booking WHERE id IN (?)', [ids.bookings]);
    await pool.query('DELETE FROM ride WHERE id IN (?)', [ids.rides]);
    await pool.query('DELETE FROM `user` WHERE id IN (?)', [ids.users]);
  }
  const settle = results => ({
    accepted: results.filter(r => r.status === 'fulfilled').length,
    full: results.filter(r => r.status === 'rejected' && r.reason instanceof BookingError && r.reason.code === 'RIDE_FULL').length,
    other: results.filter(r => r.status === 'rejected' && !(r.reason instanceof BookingError && r.reason.code === 'RIDE_FULL')).map(r => r.reason.message),
  });

  test('1 seat, 2 parallel accepts: exactly 1 accepted, 1 RIDE_FULL, no deadlock, holds consistent (repeated 8 times)', async () => {
    for (let round = 0; round < 8; round++) {
      const s = await setup(1);
      try {
        const results = await Promise.allSettled(s.bookings.slice(0, 2).map(b => withTransaction(pool, c => bookingRepo.accept(c, b, NOW))));
        expect(settle(results)).toEqual({ accepted: 1, full: 1, other: [] });
        const [[ride]] = await pool.query('SELECT status, seats_available FROM ride WHERE id = ?', [s.rideId]);
        expect(ride).toEqual({ status: 'full', seats_available: 0 });
        const [bk] = await pool.query('SELECT status FROM booking WHERE ride_id = ? ORDER BY id', [s.rideId]);
        expect(bk.map(b => b.status).sort()).toEqual(['accepted', 'rejected', 'rejected']); // the winner, the loser and the third request, auto-rejected
        const [users] = await pool.query('SELECT id, held_balance FROM `user` WHERE id IN (?)', [s.passengers]);
        const acceptedPassenger = (await pool.query("SELECT passenger_id FROM booking WHERE ride_id = ? AND status = 'accepted'", [s.rideId]))[0][0].passenger_id;
        for (const u of users) expect(u.held_balance).toBe(u.id === acceptedPassenger ? '1.00' : '0.00');
      } finally { await cleanup(s); }
    }
  });

  test('3 parallel accepts on 2 seats: exactly 2 accepted, 1 RIDE_FULL', async () => {
    const s = await setup(2);
    try {
      const results = await Promise.allSettled(s.bookings.map(b => withTransaction(pool, c => bookingRepo.accept(c, b, NOW))));
      expect(settle(results)).toEqual({ accepted: 2, full: 1, other: [] });
      const [[ride]] = await pool.query('SELECT status, seats_available FROM ride WHERE id = ?', [s.rideId]);
      expect(ride).toEqual({ status: 'full', seats_available: 0 });
    } finally { await cleanup(s); }
  });

  // Every pair of status changes on the same ride must finish without a deadlock (MySQL error 1213), and leave seats and holds consistent.
  async function raceNoDeadlock(rounds, prepare, ops) {
    for (let round = 0; round < rounds; round++) {
      const s = await setup(3);
      try {
        if (prepare) await prepare(s);
        const results = await Promise.allSettled(ops(s).map(op => withTransaction(pool, c => op(c))));
        const unexpected = results.filter(r => r.status === 'rejected' && !(r.reason instanceof BookingError)).map(r => r.reason.code || r.reason.message);
        expect(unexpected).toEqual([]); // only business outcomes (RIDE_FULL, NOT_PENDING), never a deadlock
        const [[ride]] = await pool.query('SELECT seats_total, seats_available, status FROM ride WHERE id = ?', [s.rideId]);
        const [[taken]] = await pool.query("SELECT COUNT(*) AS n FROM booking WHERE ride_id = ? AND status IN ('accepted','on_board','completed','no_show')", [s.rideId]);
        expect(ride.seats_available).toBe(ride.seats_total - taken.n);
        const [bk] = await pool.query("SELECT passenger_id, status, accepted_at FROM booking WHERE ride_id = ?", [s.rideId]);
        for (const p of s.passengers) {
          // pending and live bookings hold the deposit; a no-show, or a booking cancelled AFTER it was accepted, keeps it until the service settles it
          const holds = bk.filter(b => b.passenger_id === p && (['pending', 'accepted', 'on_board', 'no_show'].includes(b.status) || (b.status === 'cancelled' && b.accepted_at))).length;
          const [[u]] = await pool.query('SELECT held_balance FROM `user` WHERE id = ?', [p]);
          expect(u.held_balance).toBe(`${holds}.00`);
        }
      } finally { await cleanup(s); }
    }
  }
  const arrivedAndAccepted = async (s, i = 0) => {
    await pool.query("UPDATE booking SET status = 'accepted', accepted_at = ?, arrived_at = ?, arrived_point = ST_GeomFromText('POINT(35.9066 31.964)', 4326, 'axis-order=long-lat') WHERE id = ?", [new Date('2031-05-31T10:00:00Z'), new Date('2031-05-31T11:00:00Z'), s.bookings[i]]);
    await pool.query('UPDATE ride SET seats_available = seats_available - 1 WHERE id = ?', [s.rideId]);
  };

  test('an accept racing the passenger\'s cancel of the same pending request: no deadlock, one consistent outcome (15 rounds)', async () => {
    await raceNoDeadlock(15, null, s => [c => bookingRepo.accept(c, s.bookings[0], NOW), c => bookingRepo.cancelPending(c, s.bookings[0], 'passenger', 'CHANGED_MIND', NOW)]);
  });

  test('an accept racing the driver\'s reject of the same request (10 rounds)', async () => {
    await raceNoDeadlock(10, null, s => [c => bookingRepo.accept(c, s.bookings[0], NOW), c => bookingRepo.reject(c, s.bookings[0], 'DRIVER_DECLINED', NOW)]);
  });

  test('an accept of one request racing a no-show on another booking of the same ride (10 rounds)', async () => {
    await raceNoDeadlock(10, s => arrivedAndAccepted(s, 0), s => [c => bookingRepo.accept(c, s.bookings[1], NOW), c => bookingRepo.markNoShow(c, s.bookings[0], new Date('2031-05-31T12:00:00Z'))]);
  });

  test('an accept racing an on-board and a drop-off on other bookings of the same ride (10 rounds)', async () => {
    await raceNoDeadlock(10, s => arrivedAndAccepted(s, 0), s => [c => bookingRepo.accept(c, s.bookings[1], NOW), c => bookingRepo.markOnBoard(c, s.bookings[0], '0.00')]);
  });

  test('an accept racing the expiry job on the same request (10 rounds)', async () => {
    // The expiry job looks at EVERY pending request in the database, so it must not be given a far-future time: that would also expire (and
    // commit) the seeded requests. With the real clock only this test's request, made 13 hours ago, is due.
    const realNow = new Date();
    await raceNoDeadlock(10, s => pool.query('UPDATE booking SET requested_at = ? WHERE id = ?', [new Date(realNow.getTime() - 13 * HOUR), s.bookings[1]]),
      s => [c => bookingRepo.accept(c, s.bookings[1], NOW), c => bookingRepo.expirePending(c, realNow)]);
  });

  test('an accept racing the cancel of an already accepted booking on the same ride (10 rounds)', async () => {
    await raceNoDeadlock(10, s => arrivedAndAccepted(s, 0), s => [c => bookingRepo.accept(c, s.bookings[1], NOW), c => bookingRepo.cancelAccepted(c, s.bookings[0], 'passenger', 'LATE', NOW)]);
  });

  test('a no-show racing the cancel of the SAME accepted booking: no deadlock, one wins (40 rounds)', async () => {
    await raceNoDeadlock(40, s => arrivedAndAccepted(s, 0), s => [c => bookingRepo.markNoShow(c, s.bookings[0], new Date('2031-05-31T12:00:00Z')), c => bookingRepo.cancelAccepted(c, s.bookings[0], 'driver', 'REMOVED', NOW)]);
  });

  test('boarding racing the cancel of the SAME accepted booking: no deadlock, one wins (40 rounds)', async () => {
    await raceNoDeadlock(40, s => arrivedAndAccepted(s, 0), s => [c => bookingRepo.markOnBoard(c, s.bookings[0], '0.00'), c => bookingRepo.cancelAccepted(c, s.bookings[0], 'passenger', 'LATE', NOW)]);
  });

  test('two cancels, a reject and an accept, all on different requests of one ride, together (10 rounds)', async () => {
    await raceNoDeadlock(10, null, s => [c => bookingRepo.accept(c, s.bookings[0], NOW), c => bookingRepo.cancelPending(c, s.bookings[1], 'passenger', 'X', NOW), c => bookingRepo.reject(c, s.bookings[2], 'Y', NOW)]);
  });
});

test('the seeded database is unchanged after all tests', async () => {
  const [[r]] = await pool.query(`SELECT (SELECT COUNT(*) FROM ride) AS rides, (SELECT COUNT(*) FROM booking) AS bookings, (SELECT COUNT(*) FROM \`user\`) AS users,
    (SELECT COUNT(*) FROM wallet_transaction) AS ledger, (SELECT seats_available FROM ride WHERE id = 4) AS r4_seats`);
  expect(r).toEqual({ rides: 10, bookings: 16, users: 10, ledger: 35, r4_seats: 2 });
});
