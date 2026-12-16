// Backend phase B17: cancellations (FR10, FR18, UC-04, UC-24, F35, F36). Times are chosen with the fake clock; every bound is checked on both sides.
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');
const rules = require('../../src/services/cancellationRules');

const LAYLA = 1, OMAR = 2, SARA = 3;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;

let ctx, dispatch, n = 0, T0;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const at = ms => new Date(T0 + ms);
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const ledger = async bookingId => (await ctx.pool.query('SELECT user_id, type, amount FROM wallet_transaction WHERE booking_id = ? ORDER BY id', [bookingId]))[0].map(r => ({ user: r.user_id, type: r.type, amount: Number(r.amount) }));
const cancel = async (id, bookingId) => api().post(`/api/v1/bookings/${bookingId}/cancel`).set(await as(id)).send({});
const preview = async (id, bookingId) => api().get(`/api/v1/bookings/${bookingId}/cancellation-preview`).set(await as(id));
const remove = async (driver, bookingId, body = { reasonCode: 'EMERGENCY' }) => api().post(`/api/v1/bookings/${bookingId}/remove`).set(await as(driver)).send(body);
const cancelRide = async (driver, rideId, body = { reasonCode: 'VEHICLE_PROBLEM' }) => api().post(`/api/v1/rides/${rideId}/cancel`).set(await as(driver)).send(body);
const ridePreview = async (driver, rideId) => api().get(`/api/v1/rides/${rideId}/cancellation-preview`).set(await as(driver));

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279005' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R17-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R17-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}

// A ride from A to B departing `departIn` ms after T0. Returns { rideId, driverId }.
async function setupRide({ departIn, seats = 2, driverCents = 1000, driverId } = {}) {
  const driver = driverId || await makeUser({ driver: true, cents: driverCents });
  const rideId = await rideRepo.create(ctx.pool, {
    driverId: driver, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: at(departIn), estDurationMin: 18, seats });
  return { rideId, driverId: driver };
}

// A pending request (with its hold) made `ago` ms before T0, through the repositories.
async function addPending(rideId, { ago = 5 * MIN, passengerId } = {}) {
  const p = passengerId || await makeUser();
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, p, 100)).toBe(true);
    const id = await bookingRepo.createPending(c, { rideId, passengerId: p, pickup: { address: 'p', coord: [0.86 * 0 + 35.86, 31.95] }, dropoff: { address: 'd', coord: [35.94, 31.95] }, plannedKm: 5, paymentMethod: 'wallet', now: at(-ago - MIN) });
    await c.commit();
    return { bookingId: id, passengerId: p };
  } finally { c.release(); }
}

// An accepted booking, accepted `ago` ms before T0.
async function addAccepted(rideId, { ago = 5 * MIN } = {}) {
  const pending = await addPending(rideId, { ago });
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    await bookingRepo.accept(c, pending.bookingId, at(-ago));
    await c.commit();
  } finally { c.release(); }
  return pending;
}

beforeAll(async () => {
  T0 = Math.floor(Date.now() / 1000) * 1000;
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => { ctx.clock.set(new Date(T0)); dispatch.mockClear(); });

describe('the window rules (pure, every bound inclusive)', () => {
  let dep;
  beforeAll(() => { dep = new Date(T0 + 10 * HOUR); }); // T0 is set in the file's beforeAll
  test('passenger: 15 minutes after acceptance with 60 minutes left, or 9 hours before departure', () => {
    const accepted = new Date(T0), fiveHours = new Date(T0 + 5 * HOUR), twentyHours = new Date(T0 + 20 * HOUR);
    expect(rules.passengerCancelIsFree(accepted, fiveHours, new Date(T0 + 15 * MIN))).toBe(true); // the 15 minutes
    expect(rules.passengerCancelIsFree(accepted, fiveHours, new Date(T0 + 15 * MIN + SEC))).toBe(false);
    expect(rules.passengerCancelIsFree(accepted, twentyHours, new Date(T0 + 11 * HOUR))).toBe(true); // exactly 9 hours before
    expect(rules.passengerCancelIsFree(accepted, twentyHours, new Date(T0 + 11 * HOUR + SEC))).toBe(false);
    expect(rules.passengerCancelRule(accepted, twentyHours, new Date(T0 + MIN))).toBe('within_15_min');
    expect(rules.passengerCancelRule(accepted, twentyHours, new Date(T0 + HOUR))).toBe('nine_hours_before');
    expect(rules.passengerCancelRule(accepted, fiveHours, new Date(T0 + HOUR))).toBe('late');
    // the 60-minute rule: 1 minute after acceptance, but the ride leaves in 59:59
    const soon = new Date(T0 + HOUR - SEC);
    expect(rules.passengerCancelIsFree(new Date(T0 - MIN), soon, new Date(T0))).toBe(false);
    expect(rules.passengerCancelIsFree(new Date(T0 - MIN), new Date(T0 + HOUR), new Date(T0))).toBe(true);
  });
  test('driver: 10 minutes to remove, 12 hours to cancel', () => {
    expect(rules.driverRemoveIsFree(new Date(T0), new Date(T0 + 10 * MIN))).toBe(true);
    expect(rules.driverRemoveIsFree(new Date(T0), new Date(T0 + 10 * MIN + SEC))).toBe(false);
    expect(rules.driverCancelIsFree(dep, new Date(T0 + 10 * HOUR - 12 * HOUR))).toBe(true);
    expect(rules.driverCancelIsFree(dep, new Date(T0 + 10 * HOUR - 12 * HOUR + SEC))).toBe(false);
  });
});

describe('the passenger cancels', () => {
  test('accepted 10 minutes ago, ride in 2 hours: free, the deposit is released, the seat returns', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 2 * HOUR });
    const { bookingId, passengerId } = await addAccepted(rideId, { ago: 10 * MIN });
    expect((await row('ride', rideId)).seats_available).toBe(1);
    const pv = await preview(passengerId, bookingId);
    expect(pv.body.data).toEqual({ cancellable: true, free: true, rule: 'within_15_min', depositAtRisk: '0.00' });

    const res = await cancel(passengerId, bookingId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ depositRefunded: true, booking: { status: 'cancelled', cancelledBy: 'passenger', reasonCode: 'PASSENGER_CANCELLED' } });
    expect(await bal(passengerId)).toEqual({ w: 10, h: 0 });
    expect(await ledger(bookingId)).toEqual([]);
    expect((await row('ride', rideId)).seats_available).toBe(2);
    const note = sent().find(i => i.type === 'BOOKING_CANCELLED_BY_PASSENGER');
    expect(note).toMatchObject({ userId: driverId, params: { bookingId, late: 'false' } });
    expect(sent().some(i => i.type === 'DEPOSIT_RECEIVED')).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('9 hours before departure is free; one second later (with the 15 minutes used up) is late', async () => {
    const early = await setupRide({ departIn: 9 * HOUR });
    const free = await addAccepted(early.rideId, { ago: 20 * MIN });
    expect((await preview(free.passengerId, free.bookingId)).body.data).toMatchObject({ free: true, rule: 'nine_hours_before' });
    expect((await cancel(free.passengerId, free.bookingId)).body.data.depositRefunded).toBe(true);

    const justLate = await setupRide({ departIn: 9 * HOUR - SEC });
    const late = await addAccepted(justLate.rideId, { ago: 20 * MIN });
    expect((await preview(late.passengerId, late.bookingId)).body.data).toEqual({ cancellable: true, free: false, rule: 'late', depositAtRisk: '1.00' });
    expect((await cancel(late.passengerId, late.bookingId)).body.data.depositRefunded).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('exactly 15 minutes after acceptance with exactly 60 minutes left is free; a second more, or a second less left, is late', async () => {
    const edge = await setupRide({ departIn: HOUR });
    const free = await addAccepted(edge.rideId, { ago: 15 * MIN });
    expect((await cancel(free.passengerId, free.bookingId)).body.data.depositRefunded).toBe(true);

    const slow = await setupRide({ departIn: HOUR });
    const late1 = await addAccepted(slow.rideId, { ago: 15 * MIN + SEC });
    expect((await cancel(late1.passengerId, late1.bookingId)).body.data.depositRefunded).toBe(false);

    const close = await setupRide({ departIn: HOUR - SEC });
    const late2 = await addAccepted(close.rideId, { ago: MIN });
    expect((await cancel(late2.passengerId, late2.bookingId)).body.data.depositRefunded).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('accepted 16 minutes ago, ride in 3 hours: late, the deposit goes to the driver', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 3 * HOUR });
    const { bookingId, passengerId } = await addAccepted(rideId, { ago: 16 * MIN });
    const before = await bal(driverId);
    const res = await cancel(passengerId, bookingId);
    expect(res.status).toBe(200);
    expect(res.body.data.depositRefunded).toBe(false);
    expect(await bal(passengerId)).toEqual({ w: 9, h: 0 });
    expect((await bal(driverId)).w).toBeCloseTo(before.w + 1, 2);
    expect(await ledger(bookingId)).toEqual([{ user: passengerId, type: 'deposit_forfeit', amount: -1 }, { user: driverId, type: 'deposit_forfeit', amount: 1 }]);
    expect(sent()).toContainEqual({ to: 'user', userId: driverId, type: 'DEPOSIT_RECEIVED', params: { bookingId } });
    expect(sent().find(i => i.type === 'BOOKING_CANCELLED_BY_PASSENGER').params.late).toBe('true');
    await checksClean(ctx.pool, expect);
  });

  test('a cancelled seat returns and a full ride becomes available again', async () => {
    const { rideId } = await setupRide({ departIn: 5 * HOUR, seats: 1 });
    const { bookingId, passengerId } = await addAccepted(rideId, { ago: 5 * MIN });
    expect(await row('ride', rideId)).toMatchObject({ status: 'full', seats_available: 0 });
    await cancel(passengerId, bookingId);
    expect(await row('ride', rideId)).toMatchObject({ status: 'available', seats_available: 1 });
  });

  test('pending is free (as in B15); on board, completed and somebody else\'s booking are refused', async () => {
    const { rideId } = await setupRide({ departIn: 5 * HOUR });
    const { bookingId, passengerId } = await addPending(rideId);
    expect((await preview(passengerId, bookingId)).body.data).toEqual({ cancellable: true, free: true, rule: 'pending', depositAtRisk: '0.00' });
    expect((await cancel(passengerId, bookingId)).body.data.depositRefunded).toBe(true);
    expect((await preview(passengerId, bookingId)).body.data).toEqual({ cancellable: false, free: false, rule: null, depositAtRisk: '0.00' });

    const onBoard = await cancel(SARA, 4);
    expect([onBoard.status, onBoard.body.error.code]).toEqual([409, 'CANNOT_CANCEL']);
    expect((await cancel(SARA, 1)).body.error.code).toBe('CANNOT_CANCEL');
    expect((await cancel(OMAR, 4)).status).toBe(404);
    expect((await preview(OMAR, 4)).status).toBe(404);
    expect((await preview(SARA, 4)).body.data.cancellable).toBe(false);
  });
});

describe('the driver removes a passenger', () => {
  test('within 10 minutes: free, no compensation', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 5 * HOUR });
    const { bookingId, passengerId } = await addAccepted(rideId, { ago: 10 * MIN });
    const before = await bal(driverId);
    const res = await remove(driverId, bookingId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ late: false, compensation: '0.00', booking: { status: 'cancelled', cancelledBy: 'driver', reasonCode: 'EMERGENCY' } });
    expect(await bal(passengerId)).toEqual({ w: 10, h: 0 });
    expect(await bal(driverId)).toEqual(before);
    expect(await ledger(bookingId)).toEqual([]);
    expect((await row('ride', rideId)).seats_available).toBe(2);
    expect(sent()).toContainEqual({ to: 'user', userId: passengerId, type: 'PASSENGER_REMOVED', params: { bookingId, rideId, compensation: '0.00' } });
    await checksClean(ctx.pool, expect);
  });

  test('after 10 minutes: late, the driver pays 1.00 compensation and the wallet may go negative', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 5 * HOUR, driverCents: 0 });
    const { bookingId, passengerId } = await addAccepted(rideId, { ago: 10 * MIN + SEC });
    const res = await remove(driverId, bookingId, { reasonCode: 'VEHICLE_PROBLEM' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ late: true, compensation: '1.00' });
    expect(await bal(driverId)).toEqual({ w: -1, h: 0 });
    expect(await bal(passengerId)).toEqual({ w: 11, h: 0 }); // 10 + 1.00, deposit released
    expect(await ledger(bookingId)).toEqual([{ user: driverId, type: 'compensation', amount: -1 }, { user: passengerId, type: 'compensation', amount: 1 }]);
    expect(sent().find(i => i.type === 'PASSENGER_REMOVED').params.compensation).toBe('1.00');
    await checksClean(ctx.pool, expect);
  });

  test('errors: no reason, a reason outside the list, not accepted, another driver, a ride that has started', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 5 * HOUR });
    const accepted = await addAccepted(rideId);
    expect((await remove(driverId, accepted.bookingId, {})).status).toBe(422);
    expect((await remove(driverId, accepted.bookingId, { reasonCode: 'BECAUSE' })).status).toBe(422);
    expect((await remove(OMAR, accepted.bookingId)).status).toBe(404);
    expect((await remove(driverId, 99999)).status).toBe(404);
    const pending = await addPending(rideId);
    const notAccepted = await remove(driverId, pending.bookingId);
    expect([notAccepted.status, notAccepted.body.error.code]).toEqual([409, 'NOT_ACCEPTED']);
    const started = await remove(LAYLA, 4); // R3 is in progress
    expect([started.status, started.body.error.code]).toEqual([409, 'RIDE_ALREADY_STARTED']);
    expect((await row('booking', accepted.bookingId)).status).toBe('accepted');
  });
});

describe('the driver cancels the ride', () => {
  async function busyRide(departIn, driverCents = 1000) {
    const ride = await setupRide({ departIn, seats: 3, driverCents });
    const a = await addAccepted(ride.rideId, { ago: 30 * MIN });
    const b = await addAccepted(ride.rideId, { ago: 30 * MIN });
    const p = await addPending(ride.rideId);
    return { ...ride, a, b, p };
  }

  test('exactly 12 hours before departure: free, every deposit released, pending requests cancelled', async () => {
    const r = await busyRide(12 * HOUR);
    expect((await ridePreview(r.driverId, r.rideId)).body.data).toEqual({ late: false, affectedPassengers: 2, compensationPerPassenger: '0.00', compensationTotal: '0.00' });
    const before = await bal(r.driverId);
    const res = await cancelRide(r.driverId, r.rideId);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ late: false, compensatedBookingIds: [], cancelledPendingIds: [r.p.bookingId], ride: { status: 'cancelled', cancelledBy: 'driver', cancelReason: 'VEHICLE_PROBLEM' } });
    for (const x of [r.a, r.b, r.p]) {
      expect(await bal(x.passengerId)).toEqual({ w: 10, h: 0 });
      expect(await ledger(x.bookingId)).toEqual([]);
    }
    expect((await row('booking', r.a.bookingId))).toMatchObject({ status: 'cancelled', cancelled_by: 'driver', reason_code: 'DRIVER_CANCELLED_RIDE' });
    expect((await row('booking', r.p.bookingId))).toMatchObject({ status: 'cancelled', cancelled_by: 'driver', reason_code: 'DRIVER_CANCELLED_RIDE' });
    expect(await bal(r.driverId)).toEqual(before);
    const items = sent();
    expect(items.filter(i => i.type === 'RIDE_CANCELLED').map(i => i.userId).sort()).toEqual([r.a.passengerId, r.b.passengerId, r.p.passengerId].sort());
    expect(items.find(i => i.type === 'RIDE_CANCELLED' && i.userId === r.a.passengerId).params.compensation).toBe('0.00');
    expect(items.some(i => i.event === 'admin:flag')).toBe(false);
    await checksClean(ctx.pool, expect);
  });

  test('11 hours 59 minutes before: late, each accepted passenger is compensated from the driver (who may go negative)', async () => {
    const r = await busyRide(12 * HOUR - MIN, 0);
    expect((await ridePreview(r.driverId, r.rideId)).body.data).toEqual({ late: true, affectedPassengers: 2, compensationPerPassenger: '1.00', compensationTotal: '2.00' });
    const res = await cancelRide(r.driverId, r.rideId, { reasonCode: 'EMERGENCY' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ late: true, compensatedBookingIds: [r.a.bookingId, r.b.bookingId], cancelledPendingIds: [r.p.bookingId] });
    expect(await bal(r.driverId)).toEqual({ w: -2, h: 0 });
    for (const x of [r.a, r.b]) expect(await bal(x.passengerId)).toEqual({ w: 11, h: 0 });
    expect(await bal(r.p.passengerId)).toEqual({ w: 10, h: 0 }); // a pending request gets no compensation
    expect(sent().find(i => i.type === 'RIDE_CANCELLED' && i.userId === r.a.passengerId).params.compensation).toBe('1.00');
    expect(sent().find(i => i.type === 'RIDE_CANCELLED' && i.userId === r.p.passengerId).params.compensation).toBe('0.00');
    await checksClean(ctx.pool, expect);
  });

  test('errors: a ride in progress, another driver, no reason, a reason outside the list', async () => {
    const started = await cancelRide(LAYLA, 3);
    expect([started.status, started.body.error.code]).toEqual([409, 'RIDE_ALREADY_STARTED']);
    expect((await ridePreview(LAYLA, 3)).body.error.code).toBe('RIDE_ALREADY_STARTED');
    const { rideId, driverId } = await setupRide({ departIn: 20 * HOUR });
    expect((await cancelRide(OMAR, rideId)).status).toBe(404);
    expect((await ridePreview(OMAR, rideId)).status).toBe(404);
    expect((await cancelRide(driverId, rideId, {})).status).toBe(422);
    expect((await cancelRide(driverId, rideId, { reasonCode: 'BECAUSE' })).status).toBe(422);
    expect((await cancelRide(driverId, rideId)).status).toBe(200);
    expect((await cancelRide(driverId, rideId)).body.error.code).toBe('RIDE_ALREADY_STARTED'); // already cancelled
  });
});

describe('the late-cancellation flag (F36)', () => {
  test('the third late action in 30 days opens a system_review ticket at once; the fourth does not open a second', async () => {
    const driverId = await makeUser({ driver: true, cents: 3000 });
    const ticketsOf = async () => (await ctx.pool.query("SELECT * FROM support_ticket WHERE user_id = ? AND category = 'system_review'", [driverId]))[0];

    for (let i = 0; i < 2; i++) { // two late removals through the endpoint
      const { rideId } = await setupRide({ departIn: (20 + i) * HOUR, driverId });
      const b = await addAccepted(rideId, { ago: 30 * MIN });
      expect((await remove(driverId, b.bookingId)).body.data.late).toBe(true);
      expect(await ticketsOf()).toHaveLength(0);
    }

    dispatch.mockClear();
    const third = await setupRide({ departIn: 5 * HOUR, driverId }); // a late ride cancellation
    await addAccepted(third.rideId, { ago: 30 * MIN });
    expect((await cancelRide(driverId, third.rideId)).body.data.late).toBe(true);
    const tickets = await ticketsOf();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ status: 'open', ride_id: null, booking_id: null });
    expect(tickets[0].description).toMatch(/^LATE_CANCELLATIONS driver \d+: 3 late cancellations/);
    expect(sent()).toContainEqual({ to: 'admins', roles: ['support'], event: 'admin:flag', payload: { driverId, ticketId: tickets[0].id } });

    const fourth = await setupRide({ departIn: 6 * HOUR, driverId });
    const b4 = await addAccepted(fourth.rideId, { ago: 30 * MIN });
    expect((await remove(driverId, b4.bookingId)).status).toBe(200);
    expect(await ticketsOf()).toHaveLength(1);
    await checksClean(ctx.pool, expect);
  });

  test('a free cancellation never counts or flags', async () => {
    const driverId = await makeUser({ driver: true, cents: 3000 });
    for (let i = 0; i < 4; i++) {
      const { rideId } = await setupRide({ departIn: (30 + i) * HOUR, driverId });
      await addAccepted(rideId, { ago: 30 * MIN });
      expect((await cancelRide(driverId, rideId)).body.data.late).toBe(false);
    }
    expect((await ctx.pool.query("SELECT id FROM support_ticket WHERE user_id = ? AND category = 'system_review'", [driverId]))[0]).toHaveLength(0);
  });
});

describe('races', () => {
  test('the passenger cancels while the driver removes the same booking: one wins, the deposit is handled exactly once', async () => {
    for (let round = 0; round < 4; round++) {
      const { rideId, driverId } = await setupRide({ departIn: 5 * HOUR });
      const { bookingId, passengerId } = await addAccepted(rideId, { ago: 5 * MIN });
      const [byPassenger, byDriver] = await Promise.all([cancel(passengerId, bookingId), remove(driverId, bookingId)]);
      expect([byPassenger.status, byDriver.status].sort()).toEqual([200, 409]);
      expect((await row('booking', bookingId)).status).toBe('cancelled');
      expect(await bal(passengerId)).toEqual({ w: 10, h: 0 }); // both are free here: the deposit came back once, not twice
      expect((await row('ride', rideId)).seats_available).toBe(2);
    }
    await checksClean(ctx.pool, expect);
  });
});

describe('reading the ride after waiting for its lock (review after B26)', () => {
  // lockRideOf reads booking.ride_id with a plain SELECT before it waits for the ride lock, and InnoDB takes the transaction's snapshot at that first plain
  // read. A plain read of the ride AFTER the wait would therefore see the ride as it was before the other transaction committed. Here the driver's start
  // commits while the removal waits: the removal must see the ride in progress and refuse.
  test('a removal that waited for the ride lock while the ride was being started sees it started and refuses', async () => {
    const { rideId, driverId } = await setupRide({ departIn: 5 * HOUR });
    const { bookingId } = await addAccepted(rideId, { ago: 30 * MIN });
    const starter = await ctx.pool.getConnection();
    try {
      await starter.beginTransaction();
      await starter.query('SELECT id FROM ride WHERE id = ? FOR UPDATE', [rideId]);
      await starter.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [ctx.clock.now(), rideId]);
      const removal = remove(driverId, bookingId); // starts its transaction, takes its snapshot, then waits for the ride lock
      await new Promise(r => setTimeout(r, 300));
      await starter.commit();
      const res = await removal;
      expect([res.status, res.body.error && res.body.error.code]).toEqual([409, 'RIDE_ALREADY_STARTED']);
      expect((await row('booking', bookingId)).status).toBe('accepted');
    } finally { starter.release(); }
    await checksClean(ctx.pool, expect);
  });
});
