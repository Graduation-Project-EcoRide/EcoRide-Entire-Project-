// Phase 12: the scheduled jobs. For each job: set up rows, run it at a chosen `now`, check the result, then run it again with the
// same `now` and expect nothing more to happen. checks.sql must pass afterwards.
//
// The jobs open their own transactions, so each test wraps its connection in txPool(): every job "transaction" becomes a savepoint inside
// the test's transaction, and everything is rolled back at the end. The jobs also process the seeded rows that are due at the chosen `now`
// (the seed has live rides, so far-future times make them due); the tests only assert exactly on their own rows, require `failed` to be
// empty, and finish with checks.sql so the seed is processed consistently too.
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const paymentRepo = require('../src/db/paymentRepo');
const walletRepo = require('../src/db/walletRepo');
const driverRepo = require('../src/db/driverRepo');
const ticketRepo = require('../src/db/ticketRepo');
const messageRepo = require('../src/db/messageRepo');
const otpRepo = require('../src/db/otpRepo');
const jobs = require('../src/jobs');
const { subtractMonths } = require('../src/jobs/util');
const { completeRide } = require('../src/services/completion');
const S = require('./helpers/scenario');
const { LAYLA, OMAR, SUPPORT, DEP, NOW, at, MIN, HOUR, txPool } = S;

const pool = createPool(config.db.testName);
const DAY = 24 * HOUR;
// The last tests commit rows (the ledger cannot be deleted), so the test database is rebuilt when this file finishes.
afterAll(async () => {
  await pool.end();
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'reset-db.js'), 'ecoride_test', '--seed'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
});

async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c, txPool(c)); } finally { await c.rollback(); c.release(); }
}
const clean = c => S.checksClean(c, expect);
const minus = (ids, mine) => ids.filter(id => mine.includes(id));
const status = async (c, table, id) => (await c.query(`SELECT status FROM \`${table}\` WHERE id = ?`, [id]))[0][0].status;
const D = walletRepo.DEPOSIT_CENTS;
const pending = async (c, rideId, passenger, requestedAt) => {
  expect(await walletRepo.hold(c, passenger, D)).toBe(true);
  return bookingRepo.createPending(c, { rideId, passengerId: passenger, pickup: S.place('a', S.PICKUP), dropoff: S.place('b', S.DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: requestedAt });
};
// every job result must be free of failures
const ok = res => { expect(res.failed || []).toEqual([]); return res; };

describe('the job table', () => {
  test('lists the 10 jobs of the roadmap, each a function of (pool, now)', () => {
    expect(jobs.JOBS.map(j => j.name)).toEqual(['expireRequests', 'expireRides', 'autoEndRides', 'rideReminders', 'defaultUnpaid', 'autoPaidCash', 'flagLateCancellers', 'reverificationSweep', 'purgeChat', 'purgeOtp']);
    for (const j of jobs.JOBS) { expect(typeof j.run).toBe('function'); expect(j.run.length).toBe(2); expect(['minute', 'hour', 'day', 'night']).toContain(j.every); }
    expect(jobs.JOBS.filter(j => j.readOnly).map(j => j.name)).toEqual(['rideReminders']);
  });
});

describe('1. expireRequests', () => {
  test('a request expires at exactly 12 hours or when the ride leaves within 30 minutes (inclusive), and its hold is released', () => t(async (c, p) => {
    const far = await S.newRide(c, { departureAt: new Date('2032-01-01T10:00:00Z') });
    const soon = await S.newRide(c, { departureAt: new Date('2031-06-01T12:30:00Z') });
    const later = await S.newRide(c, { departureAt: new Date('2031-06-01T12:30:01Z') });
    const users = [];
    for (let i = 0; i < 4; i++) users.push(await S.newUser(c));
    const oldReq = await pending(c, far, users[0], new Date('2031-06-01T00:00:00Z')); // 12 h old at now
    const youngReq = await pending(c, far, users[1], new Date('2031-06-01T00:00:01Z')); // 11 h 59 min 59 s
    const departing = await pending(c, soon, users[2], new Date('2031-06-01T11:00:00Z')); // ride leaves in exactly 30 min
    const notYet = await pending(c, later, users[3], new Date('2031-06-01T11:00:00Z')); // 30 min 1 s
    const mine = [oldReq, youngReq, departing, notYet];
    const now = new Date('2031-06-01T12:00:00Z');

    const res = ok(await jobs.expireRequests(p, now));
    expect(minus(res.bookingIds, mine).sort((a, b) => a - b)).toEqual([oldReq, departing]);
    expect(res.affected).toBe(res.bookingIds.length);
    expect([await status(c, 'booking', oldReq), await status(c, 'booking', departing)]).toEqual(['expired', 'expired']);
    expect([await status(c, 'booking', youngReq), await status(c, 'booking', notYet)]).toEqual(['pending', 'pending']);
    expect((await S.bal(c, users[0])).h).toBe('0.00');
    expect((await S.bal(c, users[1])).h).toBe('1.00');

    expect((await jobs.expireRequests(p, now)).affected).toBe(0); // again, same now
    await clean(c);
  }));

  test('only pending requests expire: accepted ones are left alone', () => t(async (c, p) => {
    const ride = await S.newRide(c, { departureAt: new Date('2031-06-01T12:10:00Z') });
    const a = await S.acceptPassenger(c, ride, { arrive: false });
    const res = ok(await jobs.expireRequests(p, new Date('2031-06-01T12:00:00Z')));
    expect(res.bookingIds).not.toContain(a.id);
    expect(await status(c, 'booking', a.id)).toBe('accepted');
    await clean(c);
  }));
});

describe('2. expireRides', () => {
  async function unusedRide(c) {
    const ride = await S.newRide(c, { seats: 3 });
    const accepted = await S.newUser(c, '3.00'), waiting = await S.newUser(c, '3.00');
    const a = await S.acceptPassenger(c, ride, { passenger: accepted, arrive: false });
    const b = await pending(c, ride, waiting, at(NOW, -HOUR));
    return { ride, accepted, waiting, a: a.id, b };
  }

  test('a ride expires only MORE than 30 minutes after departure', () => t(async (c, p) => {
    const s = await unusedRide(c);
    expect(minus(ok(await jobs.expireRides(p, at(DEP, 30 * MIN))).rideIds, [s.ride])).toEqual([]); // exactly 30 minutes: still startable
    expect(await status(c, 'ride', s.ride)).toBe('available');
    expect(minus(ok(await jobs.expireRides(p, at(DEP, 30 * MIN + 1000))).rideIds, [s.ride])).toEqual([s.ride]);
    expect(await status(c, 'ride', s.ride)).toBe('expired');
  }));

  test('accepted bookings are cancelled by the system, the deposit comes back, the driver pays 1.00; pending requests are cancelled and released', () => t(async (c, p) => {
    const s = await unusedRide(c);
    const layla = await S.bal(c, LAYLA);
    const now = at(DEP, 31 * MIN);
    const res = ok(await jobs.expireRides(p, now));
    const mineRes = res.rides.find(r => r.rideId === s.ride);
    expect(mineRes).toEqual({ rideId: s.ride, compensatedBookingIds: [s.a], cancelledPendingIds: [s.b] });
    expect(await S.bookingRow(c, s.a)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'RIDE_EXPIRED', cancelled_at: now });
    expect(await S.bookingRow(c, s.b)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'RIDE_EXPIRED' });
    expect(await S.bal(c, s.accepted)).toEqual({ w: '4.00', h: '0.00' }); // 3.00 + the 1.00 compensation, deposit released
    expect(await S.bal(c, s.waiting)).toEqual({ w: '3.00', h: '0.00' });
    expect(await S.ledger(c, 'booking_id = ?', [s.a])).toEqual([
      { user_id: LAYLA, type: 'compensation', amount: '-1.00', status: 'completed' }, { user_id: s.accepted, type: 'compensation', amount: '1.00', status: 'completed' }]);
    expect(await S.ledger(c, 'booking_id = ?', [s.b])).toEqual([]);
    // Layla also drives the seeded ride 4, which has one accepted booking and is due too; she pays for both
    expect(Number((await S.bal(c, LAYLA)).w)).toBeCloseTo(Number(layla.w) - 2, 2);
    expect((await jobs.expireRides(p, now)).affected).toBe(0); // again, same now
    await clean(c);
  }));

  test('a ride nobody booked simply expires; rides that started, finished or were cancelled are never expired', () => t(async (c, p) => {
    const empty = await S.newRide(c);
    const { rideId: running } = await S.rideInProgress(c, [{ plannedKm: 10 }]);
    const done = await S.newRide(c);
    await c.query("UPDATE ride SET status = 'cancelled', cancelled_by = 'driver', cancelled_at = ? WHERE id = ?", [at(DEP, -DAY), done]);
    const res = ok(await jobs.expireRides(p, at(DEP, 5 * HOUR)));
    expect(minus(res.rideIds, [empty, running, done])).toEqual([empty]);
    expect(await status(c, 'ride', running)).toBe('in_progress');
    expect(await status(c, 'ride', done)).toBe('cancelled');
    await clean(c);
  }));

  test('the seeded unused rides expire consistently (a full ride compensates each accepted passenger)', () => t(async (c, p) => {
    const res = ok(await jobs.expireRides(p, new Date('2031-06-01T00:00:00Z')));
    expect(res.rideIds).toEqual(expect.arrayContaining([4, 5])); // R4 (1 accepted, 1 pending) and R5 (full, 2 accepted)
    expect(res.rides.find(r => r.rideId === 5).compensatedBookingIds).toEqual([7, 8]);
    expect(res.rides.find(r => r.rideId === 4)).toMatchObject({ compensatedBookingIds: [5], cancelledPendingIds: [6] });
    await clean(c);
  }));
});

describe('3. autoEndRides', () => {
  test('a ride is auto-ended only MORE than est_duration + 120 minutes after departure; riders are charged by planned_km and the ticket is written', () => t(async (c, p) => {
    const rider = await S.newUser(c, '3.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: rider, plannedKm: 10 }], { rate: '0.100' }); // est 40 min
    const exact = at(DEP, (40 + 120) * MIN);
    expect(minus(ok(await jobs.autoEndRides(p, exact)).rideIds, [rideId])).toEqual([]); // exactly: not yet
    expect(await status(c, 'ride', rideId)).toBe('in_progress');
    const res = ok(await jobs.autoEndRides(p, at(exact, 1000)));
    const mineRes = res.rides.find(r => r.rideId === rideId);
    expect(mineRes.fares).toEqual([{ bookingId: boarded[0].id, fareCents: 50, fallback: true, paid: true }]);
    expect(await rideRepo.findById(c, rideId)).toMatchObject({ status: 'completed', ended_by: 'system' });
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ status: 'completed', km_at_dropoff: null, fare: '0.50', payment_status: 'paid' });
    const [tickets] = await c.query("SELECT id, user_id, status, description FROM support_ticket WHERE ride_id = ? AND category = 'system_review'", [rideId]);
    expect(tickets).toHaveLength(1); // one ticket, with both notes
    expect(tickets[0]).toMatchObject({ id: mineRes.ticketId, user_id: LAYLA, status: 'open' });
    expect(tickets[0].description.split('\n')).toEqual([
      `GPS_FALLBACK booking ${boarded[0].id}: km_at_dropoff missing, charged by planned_km`,
      expect.stringMatching(/^ROUTE_LENGTH_USED ride \d+: actual_km missing/),
      `AUTO_ENDED ride ${rideId}: the driver did not end the ride, so the system ended it`]);
    expect((await jobs.autoEndRides(p, at(exact, 1000))).affected).toBe(0); // again, same now
    await clean(c);
  }));

  test('a distance the GPS already recorded is kept, and an empty ride still gets its AUTO_ENDED ticket', () => t(async (c, p) => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 10 }], { rate: '0.100' });
    await rideRepo.updateActualKm(c, rideId, '9.50');
    const empty = await S.newRide(c);
    await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [DEP, empty]);
    ok(await jobs.autoEndRides(p, at(DEP, 4 * HOUR)));
    expect((await rideRepo.findById(c, rideId)).actual_km).toBe('9.50');
    const [t1] = (await c.query("SELECT description FROM support_ticket WHERE ride_id = ? AND category = 'system_review'", [rideId]))[0];
    expect(t1.description).not.toContain('ROUTE_LENGTH_USED');
    const [t2] = (await c.query("SELECT user_id, description FROM support_ticket WHERE ride_id = ? AND category = 'system_review'", [empty]))[0];
    expect(t2).toMatchObject({ user_id: LAYLA });
    expect(t2.description).toContain('AUTO_ENDED');
    await clean(c);
  }));

  test('rides that are not in progress are left alone, and the seeded ride in progress is ended consistently', () => t(async (c, p) => {
    const res = ok(await jobs.autoEndRides(p, new Date('2031-06-01T00:00:00Z')));
    expect(res.rideIds).toContain(3); // seeded R3: Sara on board, Nour a no-show
    expect(await rideRepo.findById(c, 3)).toMatchObject({ status: 'completed', ended_by: 'system' });
    expect((await S.bookingRow(c, 4)).status).toBe('completed'); // Sara's fare
    expect((await jobs.autoEndRides(p, new Date('2031-06-01T00:00:00Z'))).affected).toBe(0);
    await clean(c);
  }));
});

describe('4. defaultUnpaid and 5. autoPaidCash', () => {
  // a ride that completed at END with: a wallet passenger who could not pay, a cash passenger who did nothing,
  // a cash passenger who confirmed, and a cash passenger whose confirmation was disputed
  async function settledRide(c, completedAt = at(DEP, 45 * MIN)) {
    const poor = await S.newUser(c, '1.00'), cashIdle = await S.newUser(c, '3.00'), cashConfirmed = await S.newUser(c, '3.00'), disputed = await S.newUser(c, '3.00');
    // the wallet passenger rides 50 km alone (fare 1.25, more than their 1.00), so the booking stays unpaid
    const solo = await S.rideInProgress(c, [{ passenger: poor, plannedKm: 50 }], { rate: '0.050' });
    await completeRide(c, solo.rideId, 'driver', '50.00', completedAt);
    // three cash passengers share another ride
    const shared = await S.rideInProgress(c, [
      { passenger: cashIdle, method: 'cash', plannedKm: 10 }, { passenger: cashConfirmed, method: 'cash', plannedKm: 10 }, { passenger: disputed, method: 'cash', plannedKm: 10 }], { seats: 4 });
    await completeRide(c, shared.rideId, 'driver', '10.00', completedAt);
    const wallet = solo.boarded[0].id;
    const [idle, confirmed, dispute] = shared.boarded.map(x => x.id);
    await paymentRepo.confirmCashByPassenger(c, confirmed, at(completedAt, 10 * MIN));
    await paymentRepo.confirmCashByPassenger(c, dispute, at(completedAt, 10 * MIN));
    await require('../src/services/payments').disputeCash(c, { bookingId: dispute, now: at(completedAt, 20 * MIN) });
    return { wallet, idle, confirmed, dispute, poor, cashIdle, cashConfirmed, disputedUser: disputed, completedAt };
  }

  test('defaultUnpaid: 24 hours after completion exactly; wallet and idle cash bookings default; confirmed and disputed ones do not', () => t(async (c, p) => {
    const s = await settledRide(c);
    const cutoffNow = at(s.completedAt, 24 * HOUR);
    const mine = [s.wallet, s.idle, s.confirmed, s.dispute];
    expect(minus(ok(await jobs.defaultUnpaid(p, at(cutoffNow, -1000))).bookingIds, mine)).toEqual([]); // 1 second early
    const res = ok(await jobs.defaultUnpaid(p, cutoffNow));
    expect(minus(res.bookingIds, mine).sort((a, b) => a - b)).toEqual([s.wallet, s.idle]);
    expect(await S.bookingRow(c, s.wallet)).toMatchObject({ payment_status: 'defaulted' });
    expect(await S.bookingRow(c, s.idle)).toMatchObject({ payment_status: 'defaulted' });
    expect((await S.bookingRow(c, s.confirmed)).payment_status).toBe('unpaid'); // waits for autoPaidCash
    expect((await S.bookingRow(c, s.dispute)).payment_status).toBe('disputed'); // Support decides
    expect(await S.bal(c, s.poor)).toEqual({ w: '-0.25', h: '0.00' }); // 1.00 deposit forfeited, fare 1.25 - 1.00 charged
    expect(await S.bal(c, s.cashIdle)).toEqual({ w: '2.00', h: '0.00' }); // deposit forfeited; the small fare is below it, so no debt
    expect(res.totalDebtCents).toBeGreaterThanOrEqual(25);
    expect((await jobs.defaultUnpaid(p, cutoffNow)).affected).toBe(0); // again, same now
    await clean(c);
  }));

  test('autoPaidCash: passenger confirmed 24 hours ago exactly and the driver is silent -> paid, deposit released; others untouched', () => t(async (c, p) => {
    const s = await settledRide(c);
    const confirmedAt = at(s.completedAt, 10 * MIN);
    expect(minus(ok(await jobs.autoPaidCash(p, at(confirmedAt, 24 * HOUR - 1000))).bookingIds, [s.idle, s.confirmed, s.dispute])).toEqual([]);
    const res = ok(await jobs.autoPaidCash(p, at(confirmedAt, 24 * HOUR)));
    expect(minus(res.bookingIds, [s.idle, s.confirmed, s.dispute, s.wallet])).toEqual([s.confirmed]);
    expect(await S.bookingRow(c, s.confirmed)).toMatchObject({ payment_status: 'paid' });
    expect(await S.bal(c, s.cashConfirmed)).toEqual({ w: '3.00', h: '0.00' }); // deposit released, no money moved
    expect((await S.bookingRow(c, s.idle)).payment_status).toBe('unpaid'); // never confirmed
    expect((await S.bookingRow(c, s.dispute)).payment_status).toBe('disputed'); // disputed: not auto-paid
    expect((await jobs.autoPaidCash(p, at(confirmedAt, 24 * HOUR))).affected).toBe(0); // again, same now
    await clean(c);
  }));

  test('a driver who confirmed in time makes it paid straight away, so neither job has anything to do', () => t(async (c, p) => {
    const s = await settledRide(c);
    await paymentRepo.confirmCashByDriver(c, s.confirmed, at(s.completedAt, 30 * MIN)); // both confirmed: paid by the repo
    expect((await S.bookingRow(c, s.confirmed)).payment_status).toBe('paid');
    const now = at(s.completedAt, 48 * HOUR);
    expect(minus(ok(await jobs.autoPaidCash(p, now)).bookingIds, [s.confirmed])).toEqual([]);
    expect(minus(ok(await jobs.defaultUnpaid(p, now)).bookingIds, [s.confirmed])).toEqual([]);
    await clean(c);
  }));

  test('the seeded unpaid wallet booking (15) defaults, the seeded dispute (14) does not', () => t(async (c, p) => {
    const now = new Date('2031-06-01T00:00:00Z');
    const res = ok(await jobs.defaultUnpaid(p, now));
    expect(res.bookingIds).toContain(15);
    expect(res.bookingIds).not.toContain(14);
    expect((await S.bookingRow(c, 14)).payment_status).toBe('disputed');
    expect(ok(await jobs.autoPaidCash(p, now)).bookingIds).not.toContain(14); // passenger confirmed, but it is disputed
    await clean(c);
  }));
});

describe('6. reverificationSweep', () => {
  test('reminders at exactly 30 and 7 days; an approved driver is suspended only once the date is BEFORE today', () => t(async (c, p) => {
    // seeded drivers 1 and 2 are due on 2033-12-31
    let res = ok(await jobs.reverificationSweep(p, new Date('2033-12-01T06:00:00Z')));
    expect(res.reminders.map(r => [r.driverId, r.daysLeft, r.reverificationDate])).toEqual([[1, 30, '2033-12-31'], [2, 30, '2033-12-31']]);
    expect(res.affected).toBe(0);
    res = ok(await jobs.reverificationSweep(p, new Date('2033-12-24T23:59:00Z')));
    expect(res.reminders.map(r => [r.driverId, r.daysLeft])).toEqual([[1, 7], [2, 7]]);
    for (const day of ['2033-11-30', '2033-12-02', '2033-12-23', '2033-12-25']) expect(ok(await jobs.reverificationSweep(p, new Date(`${day}T12:00:00Z`))).reminders).toEqual([]);
    res = ok(await jobs.reverificationSweep(p, new Date('2033-12-31T12:00:00Z'))); // the date is today: not overdue yet
    expect(res.affected).toBe(0);
    expect((await driverRepo.findByUserId(c, 1)).driver_status).toBe('approved');
  }));

  test('overdue drivers become suspended; running again changes nothing; the reminder list does not make it affected', () => t(async (c, p) => {
    const now = new Date('2034-01-01T00:00:00Z');
    const res = ok(await jobs.reverificationSweep(p, now));
    expect(res.suspendedDriverIds).toEqual([1, 2]);
    expect(res.affected).toBe(2);
    expect((await driverRepo.findByUserId(c, 1)).driver_status).toBe('suspended');
    expect((await driverRepo.findByUserId(c, 2)).driver_status).toBe('suspended');
    const again = ok(await jobs.reverificationSweep(p, now));
    expect(again.affected).toBe(0);
    expect(again.suspendedDriverIds).toEqual([]);
    await clean(c);
  }));

  test('pending, rejected and already suspended drivers are never touched, and a driver without a date is skipped', () => t(async (c, p) => {
    await jobs.reverificationSweep(p, new Date('2099-01-01T00:00:00Z'));
    expect((await driverRepo.findByUserId(c, 5)).driver_status).toBe('pending');
    expect((await driverRepo.findByUserId(c, 6)).driver_status).toBe('suspended');
    expect((await driverRepo.findByUserId(c, 10)).driver_status).toBe('rejected');
  }));

  test('a driver whose date was extended by a new document is not suspended', () => t(async (c, p) => {
    await driverRepo.setReverificationDate(c, 1, '2035-01-01');
    const res = ok(await jobs.reverificationSweep(p, new Date('2034-01-01T00:00:00Z')));
    expect(res.suspendedDriverIds).toEqual([2]);
  }));
});

describe('7. flagLateCancellers', () => {
  const lateRides = async (c, n, { cancelledBefore = 6 * HOUR, departure = new Date('2031-06-10T10:00:00Z'), driver = LAYLA } = {}) => {
    const ids = [];
    for (let i = 0; i < n; i++) {
      const id = await S.newRide(c, { driver, departureAt: new Date(departure.getTime() + i * DAY) });
      await rideRepo.cancel(c, id, 'driver', 'Vehicle problem', new Date(departure.getTime() + i * DAY - cancelledBefore));
      ids.push(id);
    }
    return ids;
  };
  const flags = async (c, driverId) => (await c.query("SELECT id, status, ride_id, description FROM support_ticket WHERE user_id = ? AND category = 'system_review' AND ride_id IS NULL ORDER BY id", [driverId]))[0];

  test('3 late cancellations in 30 days create one system_review ticket; running again does not create another', () => t(async (c, p) => {
    const rides = await lateRides(c, 3);
    const now = new Date('2031-06-20T00:00:00Z');
    const res = ok(await jobs.flagLateCancellers(p, now));
    expect(res.flagged).toEqual([{ driverId: LAYLA, ticketId: expect.any(Number), count: 3 }]);
    const [flag] = await flags(c, LAYLA);
    expect(flag).toMatchObject({ status: 'open', ride_id: null });
    expect(flag.description).toContain('LATE_CANCELLATIONS driver 1: 3 late cancellations');
    for (const id of rides) expect(flag.description).toContain(String(id));
    expect((await jobs.flagLateCancellers(p, now)).affected).toBe(0);
    expect(await flags(c, LAYLA)).toHaveLength(1);
    await clean(c);
  }));

  test('FR16 exception 1: rides that expire under accepted passengers count towards the flag, through the real expiry job', () => t(async (c, p) => {
    const rides = [];
    for (let i = 0; i < 3; i++) {
      const ride = await S.newRide(c, { departureAt: new Date(Date.UTC(2031, 5, 10 + i, 10, 0, 0)), seats: 2 });
      await S.acceptPassenger(c, ride, { arrive: false });
      rides.push(ride);
    }
    const empty = await S.newRide(c, { departureAt: new Date('2031-06-14T10:00:00Z') }); // expires with nobody: no penalty
    const now = new Date('2031-06-15T00:00:00Z');
    ok(await jobs.expireRides(p, now));
    expect((await rideRepo.findById(c, empty)).status).toBe('expired');
    const flagged = ok(await jobs.flagLateCancellers(p, now));
    expect(flagged.flagged).toEqual(expect.arrayContaining([{ driverId: LAYLA, ticketId: expect.any(Number), count: 3 + 1 }])); // Layla's seeded ride 4 also expired under its passenger
    const [flag] = await flags(c, LAYLA);
    for (const id of rides) expect(flag.description).toContain(String(id));
    expect(flag.description).toContain('expired rides');
    expect(flag.description).not.toContain(String(empty));
    await clean(c);
  }));

  test('2 late cancellations are not enough; cancellations outside the 30 days and early ones do not count', () => t(async (c, p) => {
    await lateRides(c, 2);
    await lateRides(c, 5, { cancelledBefore: 13 * HOUR, departure: new Date('2031-06-12T10:00:00Z') }); // 13 h before: not late
    expect(ok(await jobs.flagLateCancellers(p, new Date('2031-06-20T00:00:00Z'))).affected).toBe(0);
    expect(await flags(c, LAYLA)).toEqual([]);
    // the third falls out of the window: 3 late ones, but the oldest was cancelled more than 30 days before `now`
    await lateRides(c, 1, { departure: new Date('2031-06-30T10:00:00Z') });
    expect(ok(await jobs.flagLateCancellers(p, new Date('2031-07-12T00:00:00Z'))).affected).toBe(0); // only the ride cancelled on 30 June counts
  }));

  test('once the flag ticket is resolved, a driver who is still over the limit is flagged again', () => t(async (c, p) => {
    await lateRides(c, 3);
    const now = new Date('2031-06-20T00:00:00Z');
    const first = ok(await jobs.flagLateCancellers(p, now)).flagged[0].ticketId;
    await ticketRepo.resolve(c, first, SUPPORT, 'Warned the driver');
    const second = ok(await jobs.flagLateCancellers(p, now));
    expect(second.flagged).toHaveLength(1);
    expect(second.flagged[0].ticketId).not.toBe(first);
  }));

  test('a system_review ticket that belongs to a ride does not stop the flag', () => t(async (c, p) => {
    await lateRides(c, 3);
    await ticketRepo.create(c, { userId: LAYLA, rideId: (await rideRepo.listByDriver(c, LAYLA))[0].id, category: 'system_review', description: 'a ride review', now: NOW });
    expect(ok(await jobs.flagLateCancellers(p, new Date('2031-06-20T00:00:00Z'))).flagged).toHaveLength(1);
  }));

  test('late removals of accepted passengers count too, and each driver is judged on their own', () => t(async (c, p) => {
    await driverRepo.rejectVehicleChange(c, OMAR);
    const ride = await S.newRide(c, { driver: OMAR, departureAt: new Date('2031-06-10T10:00:00Z'), seats: 3 });
    for (let i = 0; i < 3; i++) {
      const a = await S.acceptPassenger(c, ride, { arrive: false });
      await bookingRepo.cancelAccepted(c, a.id, 'driver', 'REMOVED', new Date(at(NOW, 0).getTime() + 1)); // far more than 10 minutes after accepting
    }
    const res = ok(await jobs.flagLateCancellers(p, new Date('2031-06-20T00:00:00Z')));
    expect(res.flagged.map(f => f.driverId)).toEqual([OMAR]);
    expect(res.flagged[0].count).toBe(3);
  }));
});

describe('8. purgeChat and 9. purgeOtp', () => {
  test('subtractMonths clamps like MySQL', () => {
    const f = (iso, n) => subtractMonths(new Date(iso), n).toISOString();
    expect(f('2031-03-31T10:00:00Z', 1)).toBe('2031-02-28T10:00:00.000Z');
    expect(f('2032-03-31T10:00:00Z', 1)).toBe('2032-02-29T10:00:00.000Z');
    expect(f('2031-01-31T00:00:00Z', 1)).toBe('2030-12-31T00:00:00.000Z');
    expect(f('2031-06-15T12:30:45Z', 1)).toBe('2031-05-15T12:30:45.000Z');
    expect(f('2031-05-31T00:00:00Z', 3)).toBe('2031-02-28T00:00:00.000Z');
    expect(f('2031-12-01T00:00:00Z', 12)).toBe('2030-12-01T00:00:00.000Z');
  });

  test('purgeChat deletes messages sent before now - 1 month, keeps the rest, and a second run deletes nothing', () => t(async (c, p) => {
    const now = new Date('2026-12-15T12:00:00Z'); // cutoff 2026-11-15 12:00:00
    const before = await messageRepo.send(c, { bookingId: 5, senderId: 4, body: 'old', now: new Date('2026-11-15T11:59:59Z') });
    const exact = await messageRepo.send(c, { bookingId: 5, senderId: 4, body: 'on the line', now: new Date('2026-11-15T12:00:00Z') });
    const res = await jobs.purgeChat(p, now);
    expect(res.affected).toBe(2); // the seeded one from 11 October and the one a second before the cutoff
    const left = (await messageRepo.listForBooking(c, 5)).map(m => m.id);
    expect(left).not.toContain(before);
    expect(left).toContain(exact);
    expect((await c.query('SELECT COUNT(*) AS n FROM message WHERE booking_id = 1'))[0][0].n).toBe(0);
    expect((await jobs.purgeChat(p, now)).affected).toBe(0);
  }));

  test('purgeOtp deletes rows created more than 24 hours ago, keeps the rest, and a second run deletes nothing', () => t(async (c, p) => {
    const now = new Date('2031-06-01T12:00:00Z');
    const phone = '+962791999123';
    const mk = (created) => otpRepo.insert(c, { phone, purpose: 'register', codeHash: 'x'.repeat(60), now: created });
    await mk(new Date('2031-05-31T11:59:59Z')); // 24 h 1 s old
    const exact = await mk(new Date('2031-05-31T12:00:00Z')); // exactly 24 h
    const recent = await mk(new Date('2031-06-01T11:00:00Z'));
    const res = await jobs.purgeOtp(p, now);
    expect(res.affected).toBeGreaterThanOrEqual(1);
    const left = (await c.query('SELECT id FROM otp_code WHERE phone = ? ORDER BY id', [phone]))[0].map(r => r.id);
    expect(left).toEqual([exact, recent]);
    expect((await jobs.purgeOtp(p, now)).affected).toBe(0);
  }));

  test('a used (expired) code still counts for the resend limits until the purge removes it (O3)', () => t(async (c, p) => {
    const phone = '+962791999124';
    const now = new Date('2031-06-01T12:00:00Z');
    const id = await otpRepo.insert(c, { phone, purpose: 'register', codeHash: 'x'.repeat(60), now: at(now, -HOUR) });
    await otpRepo.consume(c, id, at(now, -50 * MIN));
    expect(await otpRepo.countSince(c, phone, at(now, -2 * HOUR))).toBe(1);
    await jobs.purgeOtp(p, now);
    expect(await otpRepo.countSince(c, phone, at(now, -2 * HOUR))).toBe(1); // under 24 h old: still counted
    await jobs.purgeOtp(p, at(now, 24 * HOUR));
    expect(await otpRepo.countSince(c, phone, at(now, -2 * HOUR))).toBe(0);
  }));
});

describe('10. rideReminders (read-only)', () => {
  const mk = async (c, departureAt, over = {}) => S.newRide(c, { departureAt, ...over });

  test('DEPARTURE_SOON at 15 minutes before and DEPARTURE_NOW at departure, with the driver and accepted passengers; the window is [now, now + 1 min)', () => t(async (c, p) => {
    const now = new Date('2031-06-01T09:00:00Z');
    const soon = await mk(c, at(now, 15 * MIN));
    const soonLate = await mk(c, at(now, 15 * MIN + 59000)); // still inside the minute
    const tooLate = await mk(c, at(now, 16 * MIN)); // next minute's reminder
    const tooEarly = await mk(c, at(now, 15 * MIN - 1000));
    const departing = await mk(c, now);
    const justAfter = await mk(c, at(now, 59000));
    const next = await mk(c, at(now, 60000));
    const past = await mk(c, at(now, -1000));
    const a = await S.acceptPassenger(c, soon, { arrive: false });
    const b = await S.acceptPassenger(c, departing, { arrive: false });
    const res = await jobs.rideReminders(p, now);
    expect(res.affected).toBe(0);
    const of = type => res.reminders.filter(r => r.type === type);
    const ids = type => of(type).map(r => r.rideId);
    expect(ids('DEPARTURE_SOON')).toEqual(expect.arrayContaining([soon, soonLate]));
    expect(ids('DEPARTURE_SOON')).not.toContain(tooLate);
    expect(ids('DEPARTURE_SOON')).not.toContain(tooEarly);
    expect(ids('DEPARTURE_NOW')).toEqual(expect.arrayContaining([departing, justAfter]));
    for (const id of [next, past]) expect(ids('DEPARTURE_NOW')).not.toContain(id);
    const soonReminder = of('DEPARTURE_SOON').find(r => r.rideId === soon);
    expect(soonReminder).toMatchObject({ driverId: LAYLA });
    expect(soonReminder.passengerIds).toContain(a.passenger);
    expect(of('DEPARTURE_NOW').find(r => r.rideId === departing).passengerIds).toEqual([b.passenger]);
  }));

  test('END_RIDE_PROMPT: 30 minutes after the estimated arrival of a ride still in progress', () => t(async (c, p) => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 10 }]); // departs DEP, est 40 min -> prompt at DEP + 70 min
    const promptAt = at(DEP, 70 * MIN);
    const hit = (await jobs.rideReminders(p, promptAt)).reminders.filter(r => r.type === 'END_RIDE_PROMPT');
    expect(hit.map(r => r.rideId)).toContain(rideId);
    expect(hit.find(r => r.rideId === rideId)).toMatchObject({ driverId: LAYLA, passengerIds: [] });
    for (const off of [-61000, 60000]) expect((await jobs.rideReminders(p, at(promptAt, off))).reminders.filter(r => r.type === 'END_RIDE_PROMPT').map(r => r.rideId)).not.toContain(rideId);
    await completeRide(c, rideId, 'driver', '10.00', at(DEP, 50 * MIN));
    expect((await jobs.rideReminders(p, promptAt)).reminders.filter(r => r.type === 'END_RIDE_PROMPT').map(r => r.rideId)).not.toContain(rideId);
  }));

  test('cancelled, expired and full-but-departed rides give no departure reminder; the call changes nothing and repeats the same answer', () => t(async (c, p) => {
    const now = new Date('2031-06-01T09:00:00Z');
    const cancelled = await mk(c, at(now, 15 * MIN));
    await rideRepo.cancel(c, cancelled, 'driver', 'x', at(now, -DAY));
    const inProgress = await mk(c, at(now, 15 * MIN));
    await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [now, inProgress]);
    const before = (await c.query('SELECT COUNT(*) AS n, SUM(seats_available) AS s FROM ride'))[0][0];
    const first = await jobs.rideReminders(p, now);
    const second = await jobs.rideReminders(p, now);
    expect(second).toEqual(first);
    const ids = first.reminders.map(r => r.rideId);
    expect(ids).not.toContain(cancelled);
    expect(ids).not.toContain(inProgress);
    expect((await c.query('SELECT COUNT(*) AS n, SUM(seats_available) AS s FROM ride'))[0][0]).toEqual(before);
  }));

  test('seeded rides: R4 leaves in a day, R3 started 25 minutes ago, so a reminder run now finds nothing for them', () => t(async (c, p) => {
    const res = await jobs.rideReminders(p, new Date());
    expect(res.reminders.filter(r => [3, 4, 5].includes(r.rideId))).toEqual([]);
  }));
});

describe('running everything', () => {
  test('all jobs run in the order of the job table on the seed at a far-future time, with no failures, and a second pass finds nothing to do', () => t(async (c, p) => {
    const now = new Date('2031-06-01T12:00:00Z');
    for (const j of jobs.JOBS) ok(await j.run(p, now));
    for (const j of jobs.JOBS.filter(x => !x.readOnly)) expect({ job: j.name, affected: (await j.run(p, now)).affected }).toEqual({ job: j.name, affected: 0 });
    await clean(c);
  }));
});

describe('concurrency: two copies of the same job running at once (committed data)', () => {
  // These tests COMMIT their rows and process the whole seed, so they come last; the test database is rebuilt in afterAll.
  test('2 parallel expireRequests and 2 parallel defaultUnpaid: every request/booking is handled exactly once', async () => {
    const poor = await S.newUser(pool, '1.00');
    const { rideId, boarded } = await S.rideInProgress(pool, [{ passenger: poor, plannedKm: 50 }], { rate: '0.050' });
    await completeRide(pool, rideId, 'driver', '50.00', at(DEP, 45 * MIN));
    const now = new Date('2031-06-10T00:00:00Z');
    const [a, b] = await Promise.all([jobs.defaultUnpaid(pool, now), jobs.defaultUnpaid(pool, now)]);
    expect(a.failed).toEqual([]);
    expect(b.failed).toEqual([]);
    const handled = [...a.bookingIds, ...b.bookingIds].filter(id => id === boarded[0].id);
    expect(handled).toHaveLength(1); // exactly one of the two defaulted it
    const [[u]] = await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [poor]);
    expect(u).toEqual({ wallet_balance: '-0.25', held_balance: '0.00' }); // charged once
    expect((await pool.query("SELECT COUNT(*) AS n FROM wallet_transaction WHERE booking_id = ? AND type = 'deposit_forfeit'", [boarded[0].id]))[0][0].n).toBe(2);

    const [x, y] = await Promise.all([jobs.expireRequests(pool, now), jobs.expireRequests(pool, now)]);
    expect([...x.bookingIds, ...y.bookingIds].filter(id => id === 6)).toHaveLength(1); // seeded pending request 6
    const [rx, ry] = await Promise.all([jobs.expireRides(pool, now), jobs.expireRides(pool, now)]);
    expect(rx.failed).toEqual([]);
    expect(ry.failed).toEqual([]);
    expect([...rx.rideIds, ...ry.rideIds].filter(id => id === 4)).toHaveLength(1);
    const [[dup]] = await pool.query("SELECT COUNT(*) AS n FROM wallet_transaction WHERE booking_id = 5 AND type = 'compensation'");
    expect(dup.n).toBe(2); // the compensation pair for booking 5, once
    const [ex, ey] = await Promise.all([jobs.autoEndRides(pool, now), jobs.autoEndRides(pool, now)]);
    expect(ex.failed).toEqual([]);
    expect(ey.failed).toEqual([]);
    expect([...ex.rideIds, ...ey.rideIds].filter(id => id === 3)).toHaveLength(1);
    expect((await pool.query("SELECT COUNT(*) AS n FROM wallet_transaction WHERE ride_id = 3 AND type = 'commission'"))[0][0].n).toBe(1);
  });
});
