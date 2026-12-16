// Phase 12 follow-ups agreed with the owner:
//  - approving a top-up pays the passenger's unpaid wallet bookings, oldest first, until the balance runs out;
//  - defaultUnpaid tries to collect a wallet fare once before it defaults the booking;
//  - a suspended driver's unstarted rides are cancelled with full deposit refunds, rides in progress finish, passengers are notified.
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const walletRepo = require('../src/db/walletRepo');
const jobs = require('../src/jobs');
const { completeRide } = require('../src/services/completion');
const { approveTopupAndSettle } = require('../src/services/topups');
const { payWalletBooking } = require('../src/services/payments');
const { cancelUpcomingRidesOfDriver } = require('../src/services/suspension');
const S = require('./helpers/scenario');
const { LAYLA, FINANCE, DEP, NOW, at, MIN, HOUR, txPool } = S;

const pool = createPool(config.db.testName);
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
const END = at(DEP, 45 * MIN);
const submit = (c, userId, cents) => walletRepo.submitTopup(c, { userId, amountCents: cents, cliqReference: S.ref(), cliqTransferAt: NOW, proofPath: 'p.png', now: NOW });

// A passenger with `n` completed, unpaid wallet bookings: each rides alone for `km` kilometres at 0.050 (fare km x 0.05 / 2), completed one
// hour apart, oldest first. They hold a deposit for each booking, so the wallet is `n` x 1.00 and fully held.
async function unpaidBookings(c, kms, builder = S) {
  const passenger = await builder.newUser(c, `${kms.length}.00`);
  // every ride is put in progress first, so every deposit is held before any ride is completed (otherwise the first fare could be paid
  // from money that is not yet held for the second booking)
  const running = [];
  for (const km of kms) running.push({ km, ...(await builder.rideInProgress(c, [{ passenger, plannedKm: km }], { rate: '0.050' })) });
  const ids = [];
  for (let i = 0; i < running.length; i++) {
    const res = await completeRide(c, running[i].rideId, 'driver', running[i].km.toFixed(2), at(END, i * HOUR));
    expect(res.fares[0].paid).toBe(false); // the passenger could not pay: unpaid, deposit held
    ids.push(running[i].boarded[0].id);
  }
  return { passenger, ids };
}
const payment = async (c, id) => (await S.bookingRow(c, id)).payment_status;

describe('approving a top-up pays the unpaid wallet bookings, oldest first, until the balance runs out', () => {
  test('a top-up that covers everything pays both bookings and releases both deposits', () => t(async c => {
    const { passenger, ids } = await unpaidBookings(c, [50, 50]); // fares 1.25 + 1.25
    expect(await S.bal(c, passenger)).toEqual({ w: '2.00', h: '2.00' });
    const res = await approveTopupAndSettle(c, await submit(c, passenger, 300), FINANCE, END);
    expect(res).toMatchObject({ paidBookingIds: ids, stoppedAtBookingId: null });
    expect(res.approval).toMatchObject({ userId: passenger, amountCents: 300 });
    expect(await payment(c, ids[0])).toBe('paid');
    expect(await payment(c, ids[1])).toBe('paid');
    expect(await S.bal(c, passenger)).toEqual({ w: '2.50', h: '0.00' }); // 2.00 + 3.00 - 2 x 1.25
    await clean(c);
  }));

  test('when the balance runs out the oldest unpaid booking is paid and the next stays unpaid with its deposit held', () => t(async c => {
    const { passenger, ids } = await unpaidBookings(c, [50, 50]);
    const res = await approveTopupAndSettle(c, await submit(c, passenger, 30), FINANCE, END); // wallet 2.30
    expect(res.paidBookingIds).toEqual([ids[0]]);
    expect(res.stoppedAtBookingId).toBe(ids[1]);
    expect(await payment(c, ids[0])).toBe('paid');
    expect(await payment(c, ids[1])).toBe('unpaid');
    expect(await S.bal(c, passenger)).toEqual({ w: '1.05', h: '1.00' });
    await clean(c);
  }));

  test('it stops at the first booking the balance cannot cover: a newer, cheaper booking does not jump the queue', () => t(async c => {
    const { passenger, ids } = await unpaidBookings(c, [96, 50]); // oldest fare 2.40, newer fare 1.25: both above the 1.00 deposit, so both unpaid
    const res = await approveTopupAndSettle(c, await submit(c, passenger, 50), FINANCE, END); // wallet 2.50: enough for the newer one, not the older
    expect(res.paidBookingIds).toEqual([]);
    expect(res.stoppedAtBookingId).toBe(ids[0]);
    expect(await payment(c, ids[1])).toBe('unpaid'); // payable, but it waits for the older one
    expect(await S.bal(c, passenger)).toEqual({ w: '2.50', h: '2.00' });
    await clean(c);
  }));

  test('a top-up with nothing to pay just credits the wallet; cash and disputed bookings are never paid this way', () => t(async c => {
    const p = await S.newUser(c, '3.00');
    const res = await approveTopupAndSettle(c, await submit(c, p, 500), FINANCE, END);
    expect(res).toMatchObject({ paidBookingIds: [], stoppedAtBookingId: null });
    expect(await S.bal(c, p)).toEqual({ w: '8.00', h: '0.00' });
    // Khaled (4) has a disputed cash booking (14) and wallet bookings that are paid: a top-up pays nothing
    const k = await approveTopupAndSettle(c, await submit(c, 4, 1000), FINANCE, END);
    expect(k.paidBookingIds).toEqual([]);
    expect((await S.bookingRow(c, 14)).payment_status).toBe('disputed');
    await clean(c);
  }));

  test('it returns null for a top-up that is not pending, and changes nothing', () => t(async c => {
    const p = await S.newUser(c, '1.00');
    const id = await submit(c, p, 100);
    expect(await approveTopupAndSettle(c, id, FINANCE, END)).not.toBeNull();
    expect(await approveTopupAndSettle(c, id, FINANCE, END)).toBeNull(); // already approved
    expect(await approveTopupAndSettle(c, 999999, FINANCE, END)).toBeNull();
    const rejected = await submit(c, p, 100);
    await walletRepo.rejectTopup(c, rejected, FINANCE, 'bad proof');
    expect(await approveTopupAndSettle(c, rejected, FINANCE, END)).toBeNull();
    expect(await S.bal(c, p)).toEqual({ w: '2.00', h: '0.00' });
  }));

  test('the seeded passenger Rami (unpaid wallet booking 15, fare 1.45) is paid when a top-up arrives', () => t(async c => {
    expect(await S.bal(c, 6)).toEqual({ w: '1.00', h: '1.00' });
    const res = await approveTopupAndSettle(c, await submit(c, 6, 200), FINANCE, END);
    expect(res.paidBookingIds).toEqual([15]);
    expect(await payment(c, 15)).toBe('paid');
    expect(await S.bal(c, 6)).toEqual({ w: '1.55', h: '0.00' });
    await clean(c);
  }));

  test('debt recovery still happens first: a top-up that only clears debt pays no booking', () => t(async c => {
    // Dana (7) owes 0.10 after her default; her booking 16 is a defaulted cash booking, not an unpaid wallet one
    const res = await approveTopupAndSettle(c, await submit(c, 7, 100), FINANCE, END);
    expect(res.approval.recoveredCents).toBe(10); // 1.10 outstanding, 1.00 recovered already: 0.10 left
    expect(res.paidBookingIds).toEqual([]);
    expect(await S.bal(c, 7)).toEqual({ w: '0.90', h: '0.00' });
    await clean(c);
  }));
});

describe('defaultUnpaid tries to collect a wallet fare once before defaulting', () => {
  test('a passenger who topped up in the meantime is charged instead of defaulted', () => t(async (c, p) => {
    const { passenger, ids } = await unpaidBookings(c, [50]);
    // the top-up is approved through the plain wallet function, so nothing retried the booking yet
    await walletRepo.approveTopup(c, await submit(c, passenger, 300), FINANCE, END);
    expect(await payment(c, ids[0])).toBe('unpaid');
    const now = at(END, 24 * HOUR);
    const res = await jobs.defaultUnpaid(p, now);
    expect(res.failed).toEqual([]);
    expect(res.paidBookingIds).toContain(ids[0]);
    expect(res.bookingIds).not.toContain(ids[0]);
    expect(await payment(c, ids[0])).toBe('paid');
    expect(await S.bal(c, passenger)).toEqual({ w: '2.75', h: '0.00' }); // 1.00 + 3.00 - 1.25
    expect(await S.ledger(c, "booking_id = ? AND type = 'deposit_forfeit'", [ids[0]])).toEqual([]); // no default rows
    expect((await jobs.defaultUnpaid(p, now)).paidBookingIds).not.toContain(ids[0]); // again, same now: nothing left
    await clean(c);
  }));

  test('a passenger who still cannot pay is defaulted, exactly as before', () => t(async (c, p) => {
    const { passenger, ids } = await unpaidBookings(c, [50]);
    const res = await jobs.defaultUnpaid(p, at(END, 24 * HOUR));
    expect(res.failed).toEqual([]);
    expect(res.bookingIds).toContain(ids[0]);
    expect(res.paidBookingIds).not.toContain(ids[0]);
    expect(await payment(c, ids[0])).toBe('defaulted');
    expect(await S.bal(c, passenger)).toEqual({ w: '-0.25', h: '0.00' }); // deposit forfeited, 1.25 - 1.00 owed
    await clean(c);
  }));

  test('cash bookings are never retried through the wallet', () => t(async (c, p) => {
    const cash = await S.newUser(c, '3.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: cash, method: 'cash', plannedKm: 10 }], { rate: '0.100' });
    await completeRide(c, rideId, 'driver', '10.00', END);
    const res = await jobs.defaultUnpaid(p, at(END, 24 * HOUR));
    expect(res.bookingIds).toContain(boarded[0].id);
    expect(await S.bal(c, cash)).toEqual({ w: '2.00', h: '0.00' }); // the deposit was forfeited, not the fare charged
    await clean(c);
  }));

  test('the seeded unpaid booking (15) is collected if the passenger has since been topped up, defaulted if not', () => t(async (c, p) => {
    await walletRepo.approveTopup(c, await submit(c, 6, 200), FINANCE, END);
    const res = await jobs.defaultUnpaid(p, new Date('2031-06-01T00:00:00Z'));
    expect(res.paidBookingIds).toContain(15);
    expect(await payment(c, 15)).toBe('paid');
    await clean(c);
  }));
});

describe('a suspended driver\'s rides', () => {
  const now = new Date('2034-01-01T00:00:00Z'); // the seeded drivers 1 and 2 are due on 2033-12-31
  const ledgerRows = async c => (await c.query('SELECT COUNT(*) AS n FROM wallet_transaction'))[0][0].n;

  test('a ride in progress may finish; unstarted rides are cancelled for driver_suspended; every deposit is refunded in full, with no compensation', () => t(async (c, p) => {
    const ledgerBefore = await ledgerRows(c);
    const khaled = await S.bal(c, 4), sara = await S.bal(c, 3), nour = await S.bal(c, 5);
    const res = await jobs.reverificationSweep(p, now);
    expect(res.failed).toEqual([]);
    expect(res.suspendedDriverIds).toEqual([1, 2]);

    // Layla's ride 3 is in progress and stays so; her ride 4 (available, 1 accepted + 1 pending) is cancelled; Omar's full ride 5 is cancelled
    expect((await rideRepo.findById(c, 3)).status).toBe('in_progress');
    for (const id of [4, 5]) expect(await rideRepo.findById(c, id)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', cancel_reason: 'driver_suspended', cancelled_at: now });
    for (const id of [5, 6, 7, 8]) expect(await S.bookingRow(c, id)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'driver_suspended', cancelled_at: now });

    // deposits back in full: Khaled had 2 (bookings 5 and 8) of his 3 holds on these rides, Sara 1 of 2 (booking 7), Nour her pending one
    expect(await S.bal(c, 4)).toEqual({ w: khaled.w, h: '1.00' });
    expect(await S.bal(c, 3)).toEqual({ w: sara.w, h: '5.00' }); // 6.00 - 1.00 (the other holds: booking 4 on board + a 4.00 withdrawal)
    expect(await S.bal(c, 5)).toEqual({ w: nour.w, h: '0.00' });
    expect(await ledgerRows(c)).toBe(ledgerBefore); // no compensation, no forfeit: nothing was written to the ledger
    await clean(c);
  }));

  test('the passengers to notify are returned: one per cancelled booking, with the refund', () => t(async (c, p) => {
    const res = await jobs.reverificationSweep(p, now);
    const byBooking = Object.fromEntries(res.notifications.map(n => [n.bookingId, n]));
    expect(Object.keys(byBooking).map(Number).sort((a, b) => a - b)).toEqual([5, 6, 7, 8]);
    expect(byBooking[5]).toEqual({ type: 'RIDE_CANCELLED_DRIVER_SUSPENDED', userId: 4, rideId: 4, bookingId: 5, depositRefundedCents: 100 });
    expect(byBooking[6]).toMatchObject({ userId: 5, rideId: 4 }); // the pending request is told too
    expect(byBooking[7]).toMatchObject({ userId: 3, rideId: 5 });
    expect(byBooking[8]).toMatchObject({ userId: 4, rideId: 5 });
    expect(res.cancelledRides).toEqual([
      { driverId: 1, rideId: 4, bookingIds: [5, 6], passengerIds: [4, 5] },
      { driverId: 2, rideId: 5, bookingIds: [7, 8], passengerIds: [3, 4] }]);
  }));

  test('it does not count as a late cancellation, so the driver is not flagged', () => t(async (c, p) => {
    await jobs.reverificationSweep(p, now);
    const since = new Date('2033-01-01T00:00:00Z');
    expect(await bookingRepo.lateCancellationsByDriver(c, 1, since)).toEqual({ rideIds: [], bookingIds: [], expiredRideIds: [], count: 0 });
    expect((await bookingRepo.lateCancellationsByDriver(c, 2, since)).count).toBe(0);
    expect(await bookingRepo.driversWithDriverCancellationsSince(c, since)).toEqual([]); // not even a candidate for the flag
    expect((await jobs.flagLateCancellers(p, new Date('2034-01-10T00:00:00Z'))).flagged).toEqual([]);
  }));

  test('the ride in progress can still be finished after the suspension', () => t(async (c, p) => {
    await jobs.reverificationSweep(p, now);
    const done = await completeRide(c, 3, 'driver', '8.00', at(now, HOUR));
    expect(done.rideId).toBe(3);
    expect((await rideRepo.findById(c, 3)).status).toBe('completed');
    await clean(c);
  }));

  test('running the sweep again changes nothing and notifies nobody a second time', () => t(async (c, p) => {
    await jobs.reverificationSweep(p, now);
    const again = await jobs.reverificationSweep(p, now);
    expect(again).toMatchObject({ affected: 0, suspendedDriverIds: [], cancelledRides: [], notifications: [] });
    await clean(c);
  }));

  test('a driver whose date is still ahead keeps all their rides', () => t(async (c, p) => {
    await jobs.reverificationSweep(p, new Date('2033-12-30T12:00:00Z'));
    expect((await rideRepo.findById(c, 4)).status).toBe('available');
    expect((await rideRepo.findById(c, 5)).status).toBe('full');
    expect((await S.bookingRow(c, 5)).status).toBe('accepted');
  }));

  test('cancelUpcomingRidesOfDriver can be used on its own (a ban): a custom reason, several rides, accepted and pending passengers', () => t(async c => {
    const a = await S.newUser(c, '3.00'), b = await S.newUser(c, '3.00');
    const r1 = await S.newRide(c, { seats: 2 }), r2 = await S.newRide(c, { seats: 1, departureAt: at(DEP, 3 * HOUR) });
    const acc = await S.acceptPassenger(c, r1, { passenger: a, arrive: false });
    expect(await walletRepo.hold(c, b, walletRepo.DEPOSIT_CENTS)).toBe(true);
    const pend = await bookingRepo.createPending(c, { rideId: r1, passengerId: b, pickup: S.place('a', S.PICKUP), dropoff: S.place('b', S.DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW });
    const full = await S.acceptPassenger(c, r2, { passenger: a, arrive: false }); // r2 is full with this one
    const res = await cancelUpcomingRidesOfDriver(c, LAYLA, at(NOW, 5 * MIN), 'driver_banned');
    expect(res.rides.map(r => r.rideId)).toEqual(expect.arrayContaining([r1, r2]));
    expect(res.rides.find(r => r.rideId === r1)).toMatchObject({ bookingIds: [acc.id, pend], passengerIds: [a, b] });
    expect(await rideRepo.findById(c, r2)).toMatchObject({ status: 'cancelled', cancel_reason: 'driver_banned' });
    expect(await S.bookingRow(c, full.id)).toMatchObject({ status: 'cancelled', reason_code: 'driver_banned', cancelled_by: 'system' });
    expect(await S.bal(c, a)).toEqual({ w: '3.00', h: '0.00' });
    expect(await S.bal(c, b)).toEqual({ w: '3.00', h: '0.00' });
    // running it again: nothing left to cancel
    expect((await cancelUpcomingRidesOfDriver(c, LAYLA, at(NOW, 6 * MIN))).rides.filter(r => [r1, r2].includes(r.rideId))).toEqual([]);
    await clean(c);
  }));

  test('a driver with no unstarted rides gives an empty result', () => t(async c => {
    expect(await cancelUpcomingRidesOfDriver(c, 6, now)).toEqual({ rides: [], notifications: [] });
    expect(await cancelUpcomingRidesOfDriver(c, 999999, now)).toEqual({ rides: [], notifications: [] });
  }));
});

describe('concurrency (committed data, so these come last)', () => {
  // The top-up approval takes booking locks, then the top-up row, then wallet rows; payWalletBooking and defaultUnpaid take booking then wallet.
  // They must never deadlock, and the booking must end up paid or defaulted exactly once.
  test('a top-up approval racing a manual payment and the default job on the same booking: no deadlock, one consistent outcome (6 rounds)', async () => {
    for (let round = 0; round < 6; round++) {
      const { passenger, ids } = await unpaidBookings(pool, [50]);
      const top = await submit(pool, passenger, 300);
      const now = at(END, 25 * HOUR);
      const results = await Promise.allSettled([
        withTransaction(pool, c => approveTopupAndSettle(c, top, FINANCE, END)),
        withTransaction(pool, c => payWalletBooking(c, { bookingId: ids[0], now })),
        jobs.defaultUnpaid(pool, now),
      ]);
      const unexpected = results.filter(r => r.status === 'rejected').map(r => r.reason.code || r.reason.message);
      expect(unexpected).toEqual([]);
      expect(results[2].value.failed).toEqual([]);
      const [[b]] = await pool.query('SELECT payment_status FROM booking WHERE id = ?', [ids[0]]);
      expect(['paid', 'defaulted']).toContain(b.payment_status);
      const [[u]] = await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [passenger]);
      expect(u.held_balance).toBe('0.00'); // the deposit left the hold exactly once, whichever way it went
      const [[sum]] = await pool.query("SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_transaction WHERE user_id = ? AND status = 'completed'", [passenger]);
      expect(sum.s).toBe(u.wallet_balance); // the ledger still adds up to the balance
      const [[fares]] = await pool.query("SELECT COUNT(*) AS n FROM wallet_transaction WHERE booking_id = ? AND type = 'fare' AND user_id = ?", [ids[0], passenger]);
      expect(fares.n).toBe(1); // the fare (or the default's fare - D) was charged once
    }
  });

  test('two approvals of the same top-up through the service: one wins, the booking is paid once', async () => {
    const { passenger, ids } = await unpaidBookings(pool, [50]);
    const top = await submit(pool, passenger, 300);
    const results = await Promise.allSettled([1, 2, 3].map(() => withTransaction(pool, c => approveTopupAndSettle(c, top, FINANCE, END))));
    expect(results.filter(r => r.status === 'rejected').map(r => r.reason.message)).toEqual([]);
    expect(results.filter(r => r.value !== null)).toHaveLength(1);
    const [[u]] = await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [passenger]);
    expect(u).toEqual({ wallet_balance: '2.75', held_balance: '0.00' });
    expect((await pool.query('SELECT payment_status FROM booking WHERE id = ?', [ids[0]]))[0][0].payment_status).toBe('paid');
  });
});
