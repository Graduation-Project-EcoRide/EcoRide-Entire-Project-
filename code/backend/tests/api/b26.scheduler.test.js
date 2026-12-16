// Backend phase B26: the scheduler (X4 1.4.2, F26, F41). Jobs run through runJob with the fake clock on the test database; nobody waits for a real minute.
// The tests share the seed and run in the order of the clock: each step starts from what the one before left.
const cron = require('node-cron');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { createScheduler, SCHEDULES, TIMEZONE } = require('../../src/jobs/scheduler');
const { JOBS } = require('../../src/jobs');
const { loadAppConfig } = require('../../src/config/app');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5, RAMI = 6;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const PICKUP = { lng: 35.86, lat: 31.95 }, DROPOFF = { lng: 35.94, lat: 31.95 };
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;

let ctx, n = 0, logger;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const post = async (id, path, body = {}) => api().post(`/api/v1${path}`).set(await as(id)).send(body);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const at = ms => new Date(ctx.clock.now().getTime() + ms);
const ms = d => new Date(d).getTime();
const utcDate = d => new Date(d).toISOString().slice(0, 10);

// A scheduler whose notifier is a recorder: run(name) answers { result, items } (what the job returned and what it asked to send).
function recorder() {
  const notifier = { dispatch: jest.fn(), countsChanged: jest.fn() };
  const scheduler = createScheduler({ pool: ctx.pool, clock: ctx.clock, notifier, tracker: ctx.deps.tracker, logger });
  return { notifier, scheduler, async run(name) { notifier.dispatch.mockClear(); const result = await scheduler.runJob(name); return { result, items: notifier.dispatch.mock.calls.flatMap(([i]) => i) }; } };
}

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279011' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R26-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R26-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}
async function directRide(departIn, { driverId, rate } = {}) {
  const d = driverId || await makeUser({ driver: true });
  const rideId = await rideRepo.create(ctx.pool, {
    driverId: d, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: at(departIn), estDurationMin: 18, seats: 3 });
  if (rate) await ctx.pool.query('UPDATE ride SET rate_per_km = ? WHERE id = ?', [rate, rideId]);
  return { rideId, driverId: d };
}
async function addBooking(rideId, { accept = false, method = 'wallet', cents = 1000, plannedKm = 5 } = {}) {
  const passengerId = await makeUser({ cents });
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    const bookingId = await bookingRepo.createPending(c, { rideId, passengerId, pickup: { address: 'p', coord: [PICKUP.lng, PICKUP.lat] }, dropoff: { address: 'd', coord: [DROPOFF.lng, DROPOFF.lat] }, plannedKm, paymentMethod: method, now: at(-MIN) });
    if (accept) await bookingRepo.accept(c, bookingId, ctx.clock.now());
    await c.commit();
    return { bookingId, passengerId };
  } finally { c.release(); }
}
// A completed trip made only through the REST endpoints (no GPS: the fare is by the planned distance). The clock ends at the drop-off.
async function completedTrip(options) {
  const ride = await directRide(10 * MIN, { rate: options.rate });
  const booking = await addBooking(ride.rideId, { accept: true, ...options });
  ctx.clock.set(at(10 * MIN));
  expect((await post(ride.driverId, `/rides/${ride.rideId}/start`, { backgroundLocationGranted: true })).status).toBe(200);
  expect((await post(ride.driverId, `/bookings/${booking.bookingId}/arrived`, PICKUP)).status).toBe(200);
  expect((await post(ride.driverId, `/bookings/${booking.bookingId}/on-board`)).status).toBe(200);
  const drop = await post(ride.driverId, `/bookings/${booking.bookingId}/drop-off`);
  expect(drop.status).toBe(200);
  return { ...ride, ...booking, drop: drop.body.data };
}

beforeAll(async () => {
  ctx = await makeApp();
  logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => { logger.info.mockClear(); logger.warn.mockClear(); logger.error.mockClear(); });

describe('the schedule', () => {
  test('the four expressions are valid, every job has one, and the day job runs at 03:30 Jordan time', () => {
    expect(SCHEDULES).toEqual({ minute: '* * * * *', hour: '5 * * * *', day: '30 3 * * *', night: '30 2 * * *' });
    for (const [name, expr] of Object.entries(SCHEDULES)) expect([name, cron.validate(expr)]).toEqual([name, true]);
    expect(JOBS).toHaveLength(10);
    for (const job of JOBS) expect([job.name, typeof SCHEDULES[job.every]]).toEqual([job.name, 'string']);
    expect(JOBS.filter(j => j.every === 'minute').map(j => j.name)).toEqual(['expireRequests', 'expireRides', 'autoEndRides', 'rideReminders']);
    expect(TIMEZONE).toBe('Asia/Amman');
  });

  test('start registers one node-cron task per job and stop removes them all; starting twice does not double them', () => {
    const { scheduler } = recorder();
    const before = cron.getTasks().size;
    scheduler.start();
    scheduler.start();
    expect(cron.getTasks().size).toBe(before + 10);
    scheduler.stop();
    expect(cron.getTasks().size).toBe(before);
  });

  test('SCHEDULER_ENABLED is on by default, can be switched off, and a wrong value is refused without printing secrets', () => {
    const env = { ...process.env, NODE_ENV: 'test' };
    delete env.SCHEDULER_ENABLED;
    expect(loadAppConfig(env).schedulerEnabled).toBe(true);
    expect(loadAppConfig({ ...env, SCHEDULER_ENABLED: 'false' }).schedulerEnabled).toBe(false);
    expect(loadAppConfig({ ...env, SCHEDULER_ENABLED: 'TRUE' }).schedulerEnabled).toBe(true);
    expect(loadAppConfig({ ...env, SCHEDULER_ENABLED: '' }).schedulerEnabled).toBe(true);
    expect(() => loadAppConfig({ ...env, SCHEDULER_ENABLED: 'maybe' })).toThrow(/SCHEDULER_ENABLED/);
    expect(() => loadAppConfig({ ...env, SCHEDULER_ENABLED: 'maybe' })).not.toThrow(/maybe/);
  });

  test('an unknown job name is refused', async () => {
    await expect(recorder().scheduler.runJob('nope')).rejects.toThrow(RangeError);
  });
});

describe('the jobs, in the order of the clock', () => {
  test('expireRequests: with the clock at booking 6\'s expiry it is expired, its hold released, Nour told', async () => {
    const rec = recorder();
    const expiresAt = new Date((await api().get('/api/v1/bookings/6').set(await as(NOUR))).body.data.expiresAt);
    const held = await bal(NOUR);
    ctx.clock.set(new Date(expiresAt.getTime() - SEC));
    expect((await rec.run('expireRequests')).result.affected).toBe(0); // one second early: not yet
    ctx.clock.set(expiresAt);
    const { result, items } = await rec.run('expireRequests');
    expect(result.bookingIds).toEqual([6]);
    expect(await row('booking', 6)).toMatchObject({ status: 'expired' });
    expect((await bal(NOUR)).h).toBe(held.h - 1);
    expect(items).toContainEqual({ to: 'user', userId: NOUR, type: 'BOOKING_EXPIRED', params: { bookingId: 6, rideId: 4 } });
    expect(rec.notifier.countsChanged).toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ job: 'expireRequests', affected: 1 }), 'job finished');
    expect((await rec.run('expireRequests')).result.affected).toBe(0); // safe to run again
    await checksClean(ctx.pool, expect);
  });

  test('rideReminders: 15 minutes before R4 the driver and the accepted passenger are reminded, then at departure; R3 gets the end prompt', async () => {
    const rec = recorder();
    const r4 = ms((await row('ride', 4)).departure_at), r3 = await row('ride', 3);
    ctx.clock.set(new Date(r4 - 15 * MIN));
    let { items } = await rec.run('rideReminders');
    expect(items.filter(i => i.type === 'DEPARTURE_SOON').map(i => [i.userId, i.params.rideId]).sort()).toEqual([[LAYLA, 4], [KHALED, 4]].sort());
    expect(rec.notifier.countsChanged).not.toHaveBeenCalled(); // a read-only job changes no queue

    ctx.clock.set(new Date(r4));
    ({ items } = await rec.run('rideReminders'));
    expect(items.filter(i => i.type === 'DEPARTURE_NOW').map(i => i.userId).sort()).toEqual([LAYLA, KHALED].sort());

    ctx.clock.set(new Date(ms(r3.departure_at) + (r3.est_duration_min + 30) * MIN)); // 30 minutes after the estimated arrival of R3, still in progress
    ({ items } = await rec.run('rideReminders'));
    expect(items).toEqual([{ to: 'user', userId: LAYLA, type: 'END_RIDE_PROMPT', params: { rideId: 3 } }]);
    ctx.clock.set(new Date(r4 - 20 * MIN));
    expect((await rec.run('rideReminders')).items).toEqual([]);
  });

  test('reverificationSweep: a reminder at 30 days; after the date the role is suspended, R4 is cancelled, passengers and Verification are told', async () => {
    const rec = recorder();
    const today = ctx.clock.now();
    await ctx.pool.query('UPDATE driver_profile SET reverification_date = ? WHERE user_id = ?', [utcDate(new Date(today.getTime() + 30 * DAY)), LAYLA]);
    let { result, items } = await rec.run('reverificationSweep');
    expect(result.reminders.filter(r => r.driverId === LAYLA).map(r => r.daysLeft)).toEqual([30]);
    expect(items).toContainEqual({ to: 'user', userId: LAYLA, type: 'REVERIFY_REMINDER', params: { days: 30, date: utcDate(new Date(today.getTime() + 30 * DAY)) } });
    expect(result.affected).toBe(0);

    await ctx.pool.query('UPDATE driver_profile SET reverification_date = ? WHERE user_id = ?', [utcDate(new Date(today.getTime() - DAY)), LAYLA]);
    const khaled = await bal(KHALED);
    ({ result, items } = await rec.run('reverificationSweep'));
    expect(result.suspendedDriverIds).toEqual([LAYLA]);
    expect((await ctx.pool.query('SELECT driver_status FROM driver_profile WHERE user_id = ?', [LAYLA]))[0][0].driver_status).toBe('suspended');
    expect(await row('ride', 4)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', cancel_reason: 'driver_suspended' });
    expect((await row('ride', 3)).status).toBe('in_progress'); // a ride in progress may finish
    expect((await bal(KHALED)).h).toBe(khaled.h - 1);
    expect(items).toContainEqual({ to: 'user', userId: LAYLA, type: 'DRIVER_ROLE_SUSPENDED', params: {} });
    expect(items).toContainEqual({ to: 'admins', roles: ['verification'], event: 'admin:verification_item', payload: { driverId: LAYLA, kind: 'renewal' } });
    expect(items.find(i => i.type === 'RIDE_CANCELLED_DRIVER_SUSPENDED')).toEqual({ to: 'user', userId: KHALED, type: 'RIDE_CANCELLED_DRIVER_SUSPENDED', params: { bookingId: 5, rideId: 4 } });
    expect((await rec.run('reverificationSweep')).result.affected).toBe(0);
    await checksClean(ctx.pool, expect);
  });

  test('autoEndRides: R3 is ended by the system and Sara dropped off; a passenger who never boarded is cancelled and refunded (F26); the tracker forgets the rides', async () => {
    const rec = recorder();
    const x = await directRide(10 * MIN); // a second ride: its accepted passenger never boards
    const never = await addBooking(x.rideId, { accept: true });
    ctx.clock.set(at(10 * MIN));
    expect((await post(x.driverId, `/rides/${x.rideId}/start`, { backgroundLocationGranted: true })).status).toBe(200);
    expect((await bal(never.passengerId)).h).toBe(1);

    ctx.deps.tracker.begin(3);
    const r3 = await row('ride', 3);
    const limits = [ms(r3.departure_at) + (r3.est_duration_min + 120) * MIN, ms((await row('ride', x.rideId)).departure_at) + (18 + 120) * MIN];
    ctx.clock.set(new Date(Math.min(...limits))); // exactly at the earlier limit: not yet (the rule is "more than")
    expect((await rec.run('autoEndRides')).result.affected).toBe(0);
    ctx.clock.set(new Date(Math.max(...limits) + SEC)); // one second past the later one: both are due
    const sara = await bal(SARA);
    const { result, items } = await rec.run('autoEndRides');
    expect(result.rideIds.sort((a, b) => a - b)).toEqual([3, x.rideId].sort((a, b) => a - b));

    expect(await row('ride', 3)).toMatchObject({ status: 'completed', ended_by: 'system' });
    expect(await row('booking', 4)).toMatchObject({ status: 'completed', payment_status: 'paid' });
    expect((await bal(SARA)).w).toBeLessThan(sara.w);
    expect(items).toContainEqual({ to: 'user', userId: LAYLA, type: 'RIDE_AUTO_ENDED', params: { rideId: 3 } });
    expect(items.filter(i => i.userId === SARA).map(i => i.type)).toEqual(expect.arrayContaining(['DROPPED_OFF', 'FARE_PAID', 'RATE_TRIP']));
    expect(ctx.deps.tracker.kmFor(3)).toBeNull();

    expect(await row('ride', x.rideId)).toMatchObject({ status: 'completed', ended_by: 'system' });
    expect(await row('booking', never.bookingId)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'RIDE_ENDED_NOT_BOARDED' });
    expect(await bal(never.passengerId)).toEqual({ w: 10, h: 0 });
    expect(items).toContainEqual({ to: 'user', userId: never.passengerId, type: 'BOOKING_CANCELLED_NOT_BOARDED', params: { bookingId: never.bookingId, rideId: x.rideId } });
    expect(items).toContainEqual({ to: 'user', userId: x.driverId, type: 'RIDE_AUTO_ENDED', params: { rideId: x.rideId } });
    expect((await row('ride', x.rideId)).seats_available).toBe(3);
    expect((await rec.run('autoEndRides')).result.affected).toBe(0);
    await checksClean(ctx.pool, expect);
  });

  test('expireRides: a ride nobody started: accepted passengers get the deposit plus 1.00, pending ones their hold; the driver is told', async () => {
    const rec = recorder();
    const y = await directRide(10 * MIN);
    const accepted = await addBooking(y.rideId, { accept: true }), pending = await addBooking(y.rideId);
    const driver = await bal(y.driverId);
    ctx.clock.set(at(10 * MIN + 30 * MIN)); // exactly 30 minutes past departure
    expect((await rec.run('expireRides')).result.rideIds).not.toContain(y.rideId); // "more than 30 minutes"
    ctx.clock.set(at(SEC));
    const { result, items } = await rec.run('expireRides');
    expect(result.rideIds).toEqual([y.rideId]);
    expect(await bal(accepted.passengerId)).toEqual({ w: 11, h: 0 }); // the compensation, deposit released
    expect(await bal(pending.passengerId)).toEqual({ w: 10, h: 0 });
    expect((await bal(y.driverId)).w).toBeCloseTo(driver.w - 1, 2);
    expect(items).toContainEqual({ to: 'user', userId: accepted.passengerId, type: 'RIDE_EXPIRED', params: { bookingId: accepted.bookingId, rideId: y.rideId, compensation: '1.00' } });
    expect(items).toContainEqual({ to: 'user', userId: pending.passengerId, type: 'RIDE_EXPIRED', params: { bookingId: pending.bookingId, rideId: y.rideId, compensation: '0.00' } });
    expect(items).toContainEqual({ to: 'user', userId: y.driverId, type: 'RIDE_EXPIRED_DRIVER', params: { rideId: y.rideId } });
    await checksClean(ctx.pool, expect);
  });

  test('defaultUnpaid: the seed booking 15 defaults (the passenger is told the debt, the driver the deposit); a wallet fare is collected at the last moment when the passenger topped up', async () => {
    const rec = recorder();
    const poor = await completedTrip({ cents: 100, plannedKm: 8, rate: '0.600' }); // fare 2.40 (planned distance), balance 1.00: unpaid
    expect(poor.drop.paid).toBe(false);
    await walletRepo.post(ctx.pool, { userId: poor.passengerId, type: 'topup', amountCents: 500, cliqReference: `R26-late-${Date.now()}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
    ctx.clock.set(at(24 * HOUR));
    const { result, items } = await rec.run('defaultUnpaid');
    expect(result.bookingIds).toEqual([15]);
    expect(result.paidBookingIds).toEqual([poor.bookingId]);
    expect(await row('booking', 15)).toMatchObject({ payment_status: 'defaulted' });
    expect(items).toContainEqual({ to: 'user', userId: RAMI, type: 'BOOKING_DEFAULTED', params: { bookingId: 15, debt: '0.45' } });
    expect(items).toContainEqual({ to: 'user', userId: 2, type: 'DEPOSIT_RECEIVED', params: { bookingId: 15 } });
    expect(items.filter(i => i.userId === poor.passengerId).map(i => i.type)).toEqual(expect.arrayContaining(['FARE_PAID', 'RATE_TRIP']));
    expect(items.filter(i => i.userId === poor.driverId).map(i => i.type)).toEqual(expect.arrayContaining(['FARE_PAID', 'RATE_TRIP']));
    expect((await row('booking', poor.bookingId)).payment_status).toBe('paid');
    expect((await rec.run('defaultUnpaid')).result.affected).toBe(0);
    await checksClean(ctx.pool, expect);
  });

  test('autoPaidCash: the passenger confirmed 24 hours ago and the driver never answered: paid, deposit released, both told', async () => {
    const rec = recorder();
    const t = await completedTrip({ method: 'cash' });
    expect((await post(t.passengerId, `/bookings/${t.bookingId}/cash/confirm`)).status).toBe(200);
    ctx.clock.advance(24 * HOUR - SEC);
    expect((await rec.run('autoPaidCash')).result.bookingIds).not.toContain(t.bookingId); // not yet
    ctx.clock.advance(SEC); // exactly 24 hours
    const { result, items } = await rec.run('autoPaidCash');
    expect(result.bookingIds).toEqual([t.bookingId]);
    expect((await row('booking', t.bookingId)).payment_status).toBe('paid');
    expect(await bal(t.passengerId)).toEqual({ w: 10, h: 0 });
    for (const id of [t.passengerId, t.driverId]) expect(items.filter(i => i.userId === id).map(i => i.type)).toEqual(expect.arrayContaining(['FARE_PAID', 'RATE_TRIP']));
    expect((await rec.run('autoPaidCash')).result.affected).toBe(0);
    await checksClean(ctx.pool, expect);
  });

  test('flagLateCancellers: the third late cancellation opens one ticket and alerts Support; the next run opens no second', async () => {
    const rec = recorder();
    const driverId = await makeUser({ driver: true });
    for (let i = 0; i < 3; i++) {
      const { rideId } = await directRide(5 * HOUR + i * HOUR, { driverId });
      const c = await ctx.pool.getConnection();
      try { await c.beginTransaction(); expect(await rideRepo.cancel(c, rideId, 'driver', 'VEHICLE_PROBLEM', ctx.clock.now())).toBe(1); await c.commit(); } finally { c.release(); }
    }
    const { result, items } = await rec.run('flagLateCancellers');
    expect(result.flagged.map(f => f.driverId)).toEqual([driverId]);
    const [tickets] = await ctx.pool.query("SELECT id FROM support_ticket WHERE user_id = ? AND category = 'system_review'", [driverId]);
    expect(tickets).toHaveLength(1);
    expect(items).toEqual([{ to: 'admins', roles: ['support'], event: 'admin:flag', payload: { driverId, ticketId: tickets[0].id } }]);
    expect((await rec.run('flagLateCancellers')).items).toEqual([]);
  });

  test('purgeChat and purgeOtp delete old rows and tell nobody', async () => {
    const rec = recorder();
    const chat = await rec.run('purgeChat');
    expect(chat.result.affected).toBeGreaterThanOrEqual(1); // the seed message of 2026-10-11 is more than a month old
    expect(chat.items).toEqual([]);
    expect((await ctx.pool.query('SELECT id FROM message WHERE booking_id = 1'))[0]).toEqual([]);
    ctx.clock.advance(2 * DAY);
    const otp = await rec.run('purgeOtp');
    expect(otp.items).toEqual([]);
    expect(rec.notifier.dispatch).not.toHaveBeenCalled();
  });
});

describe('running safely', () => {
  test('two runs of the same job at the same moment: one runs, the other is skipped; afterwards it can run again', async () => {
    const rec = recorder();
    const [one, two] = await Promise.all([rec.scheduler.runJob('expireRides'), rec.scheduler.runJob('expireRides')]);
    expect([one, two].filter(r => r.skipped).length).toBe(1);
    expect([one, two].find(r => !r.skipped)).toMatchObject({ affected: expect.any(Number) });
    expect(logger.warn).toHaveBeenCalledWith({ job: 'expireRides' }, 'skipped: still running');
    expect(rec.scheduler.running).toEqual([]);
    expect((await rec.scheduler.runJob('expireRides')).skipped).toBeUndefined();
    const different = await Promise.all([rec.scheduler.runJob('expireRides'), rec.scheduler.runJob('expireRequests')]);
    expect(different.some(r => r.skipped)).toBe(false); // different jobs do not block each other
  });

  test('a job that throws is logged and runJob still resolves; the next run works', async () => {
    const rec = recorder();
    const job = JOBS.find(j => j.name === 'purgeOtp');
    const original = job.run;
    job.run = async () => { throw new Error('database went away'); };
    try {
      const result = await rec.scheduler.runJob('purgeOtp');
      expect(result).toEqual({ failed: true, error: 'database went away' });
      expect(logger.error).toHaveBeenCalledWith({ job: 'purgeOtp', err: 'database went away' }, 'job failed');
      expect(rec.scheduler.running).toEqual([]);
    } finally { job.run = original; }
    expect((await rec.scheduler.runJob('purgeOtp')).failed).toBeUndefined();
  });

  test('a notification that cannot be sent does not fail the job: the database change stays and the failure is logged', async () => {
    const notifier = { dispatch: jest.fn().mockRejectedValue(new Error('push is down')), countsChanged: jest.fn() };
    const scheduler = createScheduler({ pool: ctx.pool, clock: ctx.clock, notifier, tracker: ctx.deps.tracker, logger });
    const ride = await directRide(5 * HOUR);
    const pending = await addBooking(ride.rideId); // a request that is due to expire
    ctx.clock.set(at(5 * HOUR)); // past "the ride leaves within 30 minutes"
    const result = await scheduler.runJob('expireRequests');
    await new Promise(r => setImmediate(r)); // the rejected send is handled in the background
    expect(result.failed).toBeUndefined();
    expect(result.bookingIds).toContain(pending.bookingId);
    expect((await row('booking', pending.bookingId)).status).toBe('expired'); // the change was committed before anything was sent
    expect(notifier.dispatch).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith({ job: 'expireRequests', err: 'push is down' }, 'notifications failed');
    expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ job: 'expireRequests' }), 'job finished');
  });
});

describe('review after B26', () => {
  test('rideReminders still finds a ride departing on the minute when the run fires a few seconds late', async () => {
    const rec = recorder();
    const minute = Math.floor(ctx.clock.now().getTime() / MIN) * MIN;
    const departure = new Date(minute + 30 * MIN); // exactly on a minute
    const driverId = await makeUser({ driver: true });
    const rideId = await rideRepo.create(ctx.pool, {
      driverId, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
      routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: departure, estDurationMin: 18, seats: 2 });
    ctx.clock.set(new Date(departure.getTime() - 15 * MIN + 7 * SEC)); // the run for that minute fired 7 seconds late
    const { items } = await rec.run('rideReminders');
    expect(items).toContainEqual({ to: 'user', userId: driverId, type: 'DEPARTURE_SOON', params: { rideId } });
    ctx.clock.set(new Date(departure.getTime() - 14 * MIN + 3 * SEC)); // the next minute's run: it does not remind again
    expect((await rec.run('rideReminders')).items.filter(i => i.params.rideId === rideId && i.type === 'DEPARTURE_SOON')).toEqual([]);
  });

  test('when building the notifications fails after the job committed, the result is still returned and the failure is logged as such', async () => {
    const rec = recorder();
    const job = JOBS.find(j => j.name === 'flagLateCancellers');
    const original = job.run;
    job.run = async () => ({ affected: 1, flagged: null }); // a result the notification step cannot read
    try {
      const result = await rec.scheduler.runJob('flagLateCancellers');
      expect(result).toEqual({ affected: 1, flagged: null });
      expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ job: 'flagLateCancellers' }), 'notifications failed');
      expect(logger.error).not.toHaveBeenCalledWith(expect.anything(), 'job failed');
      expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ job: 'flagLateCancellers', affected: 1 }), 'job finished');
      expect(rec.scheduler.running).toEqual([]);
    } finally { job.run = original; }
  });
});
