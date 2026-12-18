// Phase 8: the wallet ledger. Every scenario ends by running checks.sql on the same connection.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const { toCents } = require('../src/db/money');
const userRepo = require('../src/db/userRepo');
const settingRepo = require('../src/db/settingRepo');
const wallet = require('../src/db/walletRepo');
const { parseChecks } = require('../scripts/run-checks');

const BACKEND = path.resolve(__dirname, '..');
const pool = createPool(config.db.testName);
const checks = parseChecks(fs.readFileSync(path.resolve(BACKEND, '..', 'DataBase', 'checks.sql'), 'utf8'));

// The concurrency tests commit rows (the ledger cannot be deleted), so the test database is rebuilt at the end.
afterAll(async () => {
  await pool.end();
  const r = spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'reset-db.js'), 'ecoride_test', '--seed'], { cwd: BACKEND, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
});

const H = 'x'.repeat(60);
const FINANCE = 3;
const LAYLA = 1, OMAR = 2; // seeded approved drivers
let n = 0;
const phone = () => '+96279' + String(8000000 + ++n).slice(-7);
const ref = () => `T8-${Date.now()}-${++n}`;
const money = s => toCents(s);
const T = '2026-12-01T10:00:00Z';

async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}

// checks.sql must find nothing wrong
async function checksClean(c) {
  for (const ch of checks) {
    const [rows] = await c.query(ch.sql);
    expect({ check: ch.name, rows }).toEqual({ check: ch.name, rows: [] });
  }
}

async function newUser(c) {
  const { id } = await userRepo.createInactive(c, { fullName: 'Wallet Test', phone: phone(), passwordHash: H });
  await userRepo.activate(c, id);
  return id;
}
// Funds a user through the real flow: submit a top-up, Finance approves it.
async function fund(c, userId, amount) {
  const tx = await wallet.submitTopup(c, { userId, amountCents: money(amount), cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p.png', now: new Date(T) });
  const res = await wallet.approveTopup(c, tx, FINANCE, new Date(T));
  expect(res).not.toBeNull();
  return res;
}
const bal = async (c, id) => {
  const b = await wallet.getBalances(c, id);
  return { w: (b.balanceCents / 100).toFixed(2), h: (b.heldCents / 100).toFixed(2) };
};

async function newRide(c, driverId) {
  const [r] = await c.query(
    `INSERT INTO ride (driver_id, start_address, start_point, end_address, end_point, route, departure_at, est_duration_min, rate_per_km, vehicle_type, seats_total, seats_available)
     SELECT user_id, 'a', ST_GeomFromText('POINT(35.9 31.9)', 4326, 'axis-order=long-lat'), 'b', ST_GeomFromText('POINT(35.95 31.95)', 4326, 'axis-order=long-lat'),
            ST_GeomFromText('LINESTRING(35.9 31.9, 35.95 31.95)', 4326, 'axis-order=long-lat'), '2030-01-01 08:00:00', 20, 0.040, vehicle_type, 3, 3 FROM driver_profile WHERE user_id = ?`, [driverId]);
  return r.insertId;
}
const fixSeats = (c, rideId) => c.query(
  `UPDATE ride r SET seats_available = seats_total - (SELECT COUNT(*) FROM booking b WHERE b.ride_id = r.id AND b.status IN ('accepted','on_board','completed','no_show')) WHERE r.id = ?`, [rideId]);

// A booking in `status`, with the deposit held for it when it needs one (what the booking repo will do in Phase 10).
async function newBooking(c, rideId, passengerId, { status = 'pending', method = 'wallet', fare = null, payment = null, completedAt = '2026-12-01 09:00:00', holdIt = true } = {}) {
  const cols = { ride_id: rideId, passenger_id: passengerId, planned_km: '5.00', payment_method: method, status };
  const sql = `INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, accepted_at, completed_at, fare, payment_status, cancelled_by, cancelled_at)
     VALUES (?, ?, 'p', ST_GeomFromText('POINT(35.91 31.91)', 4326, 'axis-order=long-lat'), 'd', ST_GeomFromText('POINT(35.94 31.94)', 4326, 'axis-order=long-lat'), ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const accepted = status === 'pending' ? null : '2026-12-01 08:00:00';
  const done = status === 'completed';
  const [r] = await c.query(sql, [cols.ride_id, cols.passenger_id, cols.planned_km, method, status, accepted, done ? completedAt : null, done ? fare : null, done ? payment : null,
    status === 'cancelled' ? 'passenger' : null, status === 'cancelled' ? '2026-12-01 08:30:00' : null]);
  if (holdIt) expect(await wallet.hold(c, passengerId, wallet.DEPOSIT_CENTS)).toBe(true);
  await fixSeats(c, rideId);
  return r.insertId;
}
const setBooking = async (c, id, sets) => {
  if (sets.status === 'cancelled') sets = { cancelled_by: 'driver', cancelled_at: '2026-12-01 08:30:00', ...sets };
  const keys = Object.keys(sets);
  await c.query(`UPDATE booking SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map(k => sets[k]), id]);
  const [[b]] = await c.query('SELECT ride_id FROM booking WHERE id = ?', [id]);
  await fixSeats(c, b.ride_id);
};
const rows = async (c, where, params) => (await c.query(`SELECT user_id, type, amount, status FROM wallet_transaction WHERE ${where} ORDER BY id`, params))[0];

describe('hold and release', () => {
  test('hold succeeds with exactly D available and fails with D - 0.01', () => t(async c => {
    const exact = await newUser(c); await fund(c, exact, '1.00');
    expect(await wallet.hold(c, exact, 100)).toBe(true);
    expect(await bal(c, exact)).toEqual({ w: '1.00', h: '1.00' });
    const short = await newUser(c); await fund(c, short, '0.99');
    expect(await wallet.hold(c, short, 100)).toBe(false);
    expect(await bal(c, short)).toEqual({ w: '0.99', h: '0.00' });
  }));

  test('hold fails for a negative balance, a suspended or inactive user, and when the available money is already held', () => t(async c => {
    const neg = await newUser(c);
    await c.query('UPDATE `user` SET wallet_balance = -0.40 WHERE id = ?', [neg]); // checks are not run here: no ledger behind this row
    expect(await wallet.hold(c, neg, 100)).toBe(false);
    const sus = await newUser(c); await fund(c, sus, '5.00'); await userRepo.setStatus(c, sus, 'suspended');
    expect(await wallet.hold(c, sus, 100)).toBe(false);
    const inactive = (await userRepo.createInactive(c, { fullName: 'I', phone: phone(), passwordHash: H })).id;
    expect(await wallet.hold(c, inactive, 100)).toBe(false);
    const u = await newUser(c); await fund(c, u, '1.50');
    expect(await wallet.hold(c, u, 100)).toBe(true);
    expect(await wallet.hold(c, u, 100)).toBe(false); // only 0.50 is still available
    expect(await bal(c, u)).toEqual({ w: '1.50', h: '1.00' });
    expect(await wallet.hold(c, 999999, 100)).toBe(false);
  }));

  test('release gives a hold back, and throws when there is less on hold', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '3.00');
    expect(await wallet.hold(c, u, 100)).toBe(true);
    await wallet.release(c, u, 100);
    expect(await bal(c, u)).toEqual({ w: '3.00', h: '0.00' });
    await expect(wallet.release(c, u, 1)).rejects.toMatchObject({ code: 'HOLD_UNDERFLOW' });
    await expect(wallet.release(c, u, 0)).rejects.toThrow(RangeError);
    await expect(wallet.release(c, u, 1.5)).rejects.toThrow(TypeError);
    await checksClean(c);
  }));

  test('a hold with a booking behind it is consistent for checks.sql; the amount must be a positive integer', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '5.00');
    await newBooking(c, await newRide(c, LAYLA), u);
    expect(await bal(c, u)).toEqual({ w: '5.00', h: '1.00' });
    await expect(wallet.hold(c, u, -100)).rejects.toThrow(RangeError);
    await expect(wallet.hold(c, u, 100.5)).rejects.toThrow(TypeError);
    await checksClean(c);
  }));
});

describe('post', () => {
  test('a completed row changes the balance, a pending row does not', () => t(async c => {
    const u = await newUser(c);
    await wallet.post(c, { userId: u, type: 'compensation', amountCents: 250 });
    expect(await bal(c, u)).toEqual({ w: '2.50', h: '0.00' });
    await wallet.post(c, { userId: u, type: 'topup', amountCents: 1000, status: 'pending', cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' });
    expect(await bal(c, u)).toEqual({ w: '2.50', h: '0.00' });
    await checksClean(c);
  }));

  test('refuses an unknown type, a zero or fractional amount, an impossible row and an unknown user', () => t(async c => {
    const u = await newUser(c);
    await expect(wallet.post(c, { userId: u, type: 'bonus', amountCents: 100 })).rejects.toThrow(RangeError);
    await expect(wallet.post(c, { userId: u, type: 'compensation', amountCents: 0 })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_wt_nonzero' });
    await expect(wallet.post(c, { userId: u, type: 'compensation', amountCents: 1.5 })).rejects.toThrow(TypeError);
    await expect(wallet.post(c, { userId: u, type: 'commission', amountCents: -10 })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_wt_commission' });
    await expect(wallet.post(c, { userId: 999999, type: 'compensation', amountCents: 100 })).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
    expect(await bal(c, u)).toEqual({ w: '0.00', h: '0.00' });
  }));
});

describe('wallet fare', () => {
  test('pays the driver, debits the passenger and releases the deposit hold', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '5.00');
    const ride = await newRide(c, LAYLA);
    const b = await newBooking(c, ride, p, { status: 'accepted' });
    const driverBefore = await bal(c, LAYLA);
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '0.85', payment_status: 'paid' });
    expect(await wallet.chargeFare(c, { passengerId: p, driverId: LAYLA, bookingId: b, fareCents: 85, now: new Date(T) })).toBe(true);
    expect(await bal(c, p)).toEqual({ w: '4.15', h: '0.00' });
    expect((await bal(c, LAYLA)).w).toBe((Number(driverBefore.w) + 0.85).toFixed(2));
    expect(await rows(c, 'booking_id = ?', [b])).toEqual([
      { user_id: p, type: 'fare', amount: '-0.85', status: 'completed' }, { user_id: LAYLA, type: 'fare', amount: '0.85', status: 'completed' }]);
    const [[row]] = await c.query('SELECT ride_id FROM wallet_transaction WHERE booking_id = ? LIMIT 1', [b]);
    expect(row.ride_id).toBe(ride);
    await checksClean(c);
  }));

  test('returns false and changes nothing when the passenger cannot pay (UC-05 5a.1)', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '1.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '1.25', payment_status: 'unpaid' });
    const before = await rows(c, 'booking_id = ?', [b]);
    expect(await wallet.chargeFare(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: 125 })).toBe(false);
    expect(await bal(c, p)).toEqual({ w: '1.00', h: '1.00' }); // balance and hold untouched
    expect(await rows(c, 'booking_id = ?', [b])).toEqual(before);
    await checksClean(c);
  }));

  test('the fare may use the deposit: balance 1.20, hold 1.00, fare 1.20 is paid', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '1.20');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '1.20', payment_status: 'paid' });
    expect(await wallet.chargeFare(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: 120 })).toBe(true);
    expect(await bal(c, p)).toEqual({ w: '0.00', h: '0.00' });
    await checksClean(c);
  }));

  test('money held for another booking is not spent on this fare', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '3.00');
    const b1 = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await newBooking(c, await newRide(c, LAYLA), p, { status: 'accepted' });
    await newBooking(c, await newRide(c, LAYLA), p, { status: 'accepted' }); // 3.00 held for 3 bookings
    await setBooking(c, b1, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '1.50', payment_status: 'unpaid' });
    expect(await wallet.chargeFare(c, { passengerId: p, driverId: OMAR, bookingId: b1, fareCents: 150 })).toBe(false); // wallet 3.00 >= 1.50, but 2.00 is held elsewhere
    expect(await bal(c, p)).toEqual({ w: '3.00', h: '3.00' });
    await checksClean(c);
  }));

  test('a zero fare only releases the hold; a negative fare is refused', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '2.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '0.00', payment_status: 'paid' });
    expect(await wallet.chargeFare(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: 0 })).toBe(true);
    expect(await bal(c, p)).toEqual({ w: '2.00', h: '0.00' });
    expect(await rows(c, 'booking_id = ?', [b])).toEqual([]);
    await expect(wallet.chargeFare(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: -5 })).rejects.toThrow(RangeError);
    await checksClean(c);
  }));
});

describe('deposit forfeit, compensation, default, commission', () => {
  test('forfeitDeposit (no-show): passenger -D, driver +D, hold released', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '4.00');
    const b = await newBooking(c, await newRide(c, LAYLA), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'no_show' });
    const before = await bal(c, LAYLA);
    await wallet.forfeitDeposit(c, { passengerId: p, driverId: LAYLA, bookingId: b, now: new Date(T) });
    expect(await bal(c, p)).toEqual({ w: '3.00', h: '0.00' });
    expect((await bal(c, LAYLA)).w).toBe((Number(before.w) + 1).toFixed(2));
    expect(await rows(c, "booking_id = ? AND type = 'deposit_forfeit'", [b])).toEqual([
      { user_id: p, type: 'deposit_forfeit', amount: '-1.00', status: 'completed' }, { user_id: LAYLA, type: 'deposit_forfeit', amount: '1.00', status: 'completed' }]);
    await checksClean(c);
  }));

  test('forfeitDeposit without a hold throws and changes nothing', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '4.00');
    const b = await newBooking(c, await newRide(c, LAYLA), p, { status: 'accepted', holdIt: false });
    await expect(wallet.forfeitDeposit(c, { passengerId: p, driverId: LAYLA, bookingId: b })).rejects.toMatchObject({ code: 'HOLD_UNDERFLOW' });
    expect(await bal(c, p)).toEqual({ w: '4.00', h: '0.00' });
    expect(await rows(c, "booking_id = ?", [b])).toEqual([]);
  }));

  test('payCompensation (late driver cancel): driver -1.00, passenger +1.00, passenger hold released', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '2.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'cancelled' });
    const before = await bal(c, OMAR);
    await wallet.payCompensation(c, { driverId: OMAR, passengerId: p, bookingId: b, now: new Date(T) });
    expect(await bal(c, p)).toEqual({ w: '3.00', h: '0.00' });
    expect((await bal(c, OMAR)).w).toBe((Number(before.w) - 1).toFixed(2));
    expect(await rows(c, "booking_id = ?", [b])).toEqual([
      { user_id: OMAR, type: 'compensation', amount: '-1.00', status: 'completed' }, { user_id: p, type: 'compensation', amount: '1.00', status: 'completed' }]);
    await checksClean(c);
  }));

  test('chargeCommission takes the current setting from the driver once per ride; a second call gives CONFLICT', () => t(async c => {
    const ride = await newRide(c, LAYLA);
    const before = await bal(c, LAYLA);
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: ride, faresCents: 100, now: new Date(T) })).toBe(10);
    expect((await bal(c, LAYLA)).w).toBe((Number(before.w) - 0.10).toFixed(2));
    await expect(wallet.chargeCommission(c, { driverId: LAYLA, rideId: ride, faresCents: 100 })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_wt_commission_ride' });
    expect((await bal(c, LAYLA)).w).toBe((Number(before.w) - 0.10).toFixed(2)); // the failed second call changed nothing
    await settingRepo.update(c, 'commission_per_ride', '0.12');
    const ride2 = await newRide(c, LAYLA);
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: ride2, faresCents: 100 })).toBe(12);
    const [[row]] = await c.query("SELECT amount, ride_id FROM wallet_transaction WHERE ride_id = ? AND type = 'commission'", [ride2]);
    expect(row).toEqual({ amount: '-0.12', ride_id: ride2 });
  }));

  test('F56: the commission is never more than 20% of the fares the ride earned (rounded down to the cent)', () => t(async c => {
    const before = await bal(c, LAYLA);
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: await newRide(c, LAYLA), faresCents: 15, now: new Date(T) })).toBe(3); // 20% of 0.15
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: await newRide(c, LAYLA), faresCents: 50, now: new Date(T) })).toBe(10); // 20% of 0.50 = the setting
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: await newRide(c, LAYLA), faresCents: 200, now: new Date(T) })).toBe(10); // the setting is the most
    expect(await wallet.chargeCommission(c, { driverId: LAYLA, rideId: await newRide(c, LAYLA), faresCents: 4, now: new Date(T) })).toBe(0); // under 1 cent: nothing, no row
    expect((await bal(c, LAYLA)).w).toBe((Number(before.w) - 0.23).toFixed(2));
    await expect(wallet.chargeCommission(c, { driverId: LAYLA, rideId: await newRide(c, LAYLA) })).rejects.toThrow(TypeError);
    await checksClean(c);
  }));

  test('recordDefault: forfeit pair, then passenger fare - D, driver not credited for the fare', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '1.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted', method: 'cash' });
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '2.40', payment_status: 'defaulted' });
    const before = await bal(c, OMAR);
    expect(await wallet.recordDefault(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: 240, now: new Date(T) })).toBe(140);
    expect(await bal(c, p)).toEqual({ w: '-1.40', h: '0.00' });
    expect((await bal(c, OMAR)).w).toBe((Number(before.w) + 1).toFixed(2)); // only the deposit
    expect(await rows(c, 'booking_id = ?', [b])).toEqual([
      { user_id: p, type: 'deposit_forfeit', amount: '-1.00', status: 'completed' }, { user_id: OMAR, type: 'deposit_forfeit', amount: '1.00', status: 'completed' },
      { user_id: p, type: 'fare', amount: '-1.40', status: 'completed' }]);
    await checksClean(c);
  }));

  test('recordDefault with a fare the deposit covers writes no fare row', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '1.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted', method: 'cash' });
    await setBooking(c, b, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '0.80', payment_status: 'defaulted' });
    expect(await wallet.recordDefault(c, { passengerId: p, driverId: OMAR, bookingId: b, fareCents: 80 })).toBe(0);
    expect(await bal(c, p)).toEqual({ w: '0.00', h: '0.00' });
    expect((await rows(c, "booking_id = ? AND type = 'fare'", [b]))).toEqual([]);
    await checksClean(c);
  }));
});

describe('top-ups', () => {
  test('submit is pending with no balance change; a reused CliQ reference gives CONFLICT', () => t(async c => {
    const u = await newUser(c);
    const reference = ref();
    const id = await wallet.submitTopup(c, { userId: u, amountCents: 1000, cliqReference: reference, cliqTransferAt: new Date(T), proofPath: 'p.png' });
    expect(await bal(c, u)).toEqual({ w: '0.00', h: '0.00' });
    await expect(wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: reference, cliqTransferAt: new Date(T), proofPath: 'p.png' })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_wt_live_cliq_reference' });
    await expect(wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: 'CQ-100001', cliqTransferAt: new Date(T), proofPath: 'p.png' })).rejects.toMatchObject({ code: 'CONFLICT' }); // seeded reference
    await expect(wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: ref(), cliqTransferAt: new Date(T) })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_wt_topup' }); // proof is required
    await expect(wallet.submitTopup(c, { userId: u, amountCents: -5, cliqReference: ref() })).rejects.toThrow(RangeError);
    expect((await rows(c, 'id = ?', [id]))[0]).toMatchObject({ status: 'pending', amount: '10.00' });
    await checksClean(c);
  }));

  test('O14: a rejected top-up\'s CliQ reference can be submitted again, but only while no other top-up holds it', () => t(async c => {
    const u = await newUser(c);
    const reference = ref();
    const first = await wallet.submitTopup(c, { userId: u, amountCents: 1000, cliqReference: reference, cliqTransferAt: new Date(T), proofPath: 'p.png' });
    expect(await wallet.rejectTopup(c, first, FINANCE, 'AMOUNT_MISMATCH: sent 5.00')).toBe(1);
    const second = await wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: reference, cliqTransferAt: new Date(T), proofPath: 'p.png' });
    expect(second).toBeGreaterThan(first);
    await expect(wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: reference, cliqTransferAt: new Date(T), proofPath: 'p.png' })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_wt_live_cliq_reference' });
    await checksClean(c);
  }));

  test('approve credits the balance and records the admin; approving again returns null', () => t(async c => {
    const u = await newUser(c);
    const id = await wallet.submitTopup(c, { userId: u, amountCents: 1000, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p.png' });
    const res = await wallet.approveTopup(c, id, FINANCE, new Date(T));
    expect(res).toEqual({ userId: u, amountCents: 1000, recovered: [], recoveredCents: 0 });
    expect(await bal(c, u)).toEqual({ w: '10.00', h: '0.00' });
    const [[row]] = await c.query('SELECT status, processed_by FROM wallet_transaction WHERE id = ?', [id]);
    expect(row).toEqual({ status: 'completed', processed_by: FINANCE });
    expect(await wallet.approveTopup(c, id, FINANCE)).toBeNull();
    expect(await wallet.approveTopup(c, 999999, FINANCE)).toBeNull();
    expect(await bal(c, u)).toEqual({ w: '10.00', h: '0.00' });
    await checksClean(c);
  }));

  test('reject needs a note, works once, and changes no balance', () => t(async c => {
    const u = await newUser(c);
    const id = await wallet.submitTopup(c, { userId: u, amountCents: 700, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p.png' });
    await expect(wallet.rejectTopup(c, id, FINANCE, '')).rejects.toThrow(RangeError);
    expect(await wallet.rejectTopup(c, id, FINANCE, 'Proof does not match')).toBe(1);
    expect(await wallet.rejectTopup(c, id, FINANCE, 'again')).toBe(0);
    expect(await wallet.approveTopup(c, id, FINANCE)).toBeNull(); // a rejected top-up cannot be approved
    expect(await bal(c, u)).toEqual({ w: '0.00', h: '0.00' });
    expect((await rows(c, 'id = ?', [id]))[0].status).toBe('rejected');
    await checksClean(c);
  }));

  test('only top-ups can be approved or rejected here', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '10.00');
    const w = await wallet.requestWithdrawal(c, { userId: u, amountCents: 300, payoutName: 'N', payoutAlias: 'a', isApprovedDriver: false });
    expect(await wallet.approveTopup(c, w, FINANCE)).toBeNull();
    expect(await wallet.rejectTopup(c, w, FINANCE, 'x')).toBe(0);
    await checksClean(c);
  }));
});

describe('debt recovery inside top-up approval', () => {
  // A passenger who defaulted on two bookings: 2.40 owed to driver A (F = 2.40) and 1.00 to driver B (F = 2.00). Balance -2.40.
  async function indebted(c) {
    const p = await newUser(c); await fund(c, p, '2.00');
    const bA = await newBooking(c, await newRide(c, LAYLA), p, { status: 'accepted', method: 'cash' });
    const bB = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted', method: 'cash' });
    await setBooking(c, bA, { status: 'completed', completed_at: '2026-12-01 09:00:00', fare: '2.40', payment_status: 'defaulted' });
    await setBooking(c, bB, { status: 'completed', completed_at: '2026-12-02 09:00:00', fare: '2.00', payment_status: 'defaulted' });
    expect(await wallet.recordDefault(c, { passengerId: p, driverId: LAYLA, bookingId: bA, fareCents: 240 })).toBe(140);
    expect(await wallet.recordDefault(c, { passengerId: p, driverId: OMAR, bookingId: bB, fareCents: 200 })).toBe(100);
    expect(await bal(c, p)).toEqual({ w: '-2.40', h: '0.00' });
    await checksClean(c);
    return { p, bA, bB };
  }
  const topup = async (c, p, amount) => wallet.approveTopup(c, await wallet.submitTopup(c, { userId: p, amountCents: money(amount), cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' }), FINANCE, new Date(T));
  const recovery = async (c, b) => (await rows(c, "booking_id = ? AND type = 'debt_recovery'", [b])).map(r => r.amount);

  test('a 5.00 top-up: A gets +1.40, B gets +1.00, the passenger ends at 2.60', () => t(async c => {
    const { p, bA, bB } = await indebted(c);
    const [a0, b0] = [await bal(c, LAYLA), await bal(c, OMAR)];
    const res = await topup(c, p, '5.00');
    expect(res.recovered).toEqual([{ bookingId: bA, driverId: LAYLA, cents: 140 }, { bookingId: bB, driverId: OMAR, cents: 100 }]);
    expect(await bal(c, p)).toEqual({ w: '2.60', h: '0.00' });
    expect((await bal(c, LAYLA)).w).toBe((Number(a0.w) + 1.40).toFixed(2));
    expect((await bal(c, OMAR)).w).toBe((Number(b0.w) + 1.00).toFixed(2));
    expect(await recovery(c, bA)).toEqual(['1.40']);
    expect(await recovery(c, bB)).toEqual(['1.00']);
    await checksClean(c);
  }));

  test('a 2.00 top-up: A +1.40, B +0.60, the passenger ends at -0.40', () => t(async c => {
    const { p, bB } = await indebted(c);
    const res = await topup(c, p, '2.00');
    expect(res.recovered.map(r => r.cents)).toEqual([140, 60]);
    expect(res.recoveredCents).toBe(200);
    expect(await bal(c, p)).toEqual({ w: '-0.40', h: '0.00' });
    expect(await recovery(c, bB)).toEqual(['0.60']);
    await checksClean(c);
  }));

  test('a later top-up continues where recovery stopped (B gets the remaining 0.40)', () => t(async c => {
    const { p, bB } = await indebted(c);
    await topup(c, p, '2.00'); // A 1.40 + B 0.60, balance -0.40
    const res = await topup(c, p, '1.00'); // R = min(1.00, 0.40) = 0.40
    expect(res.recovered).toEqual([{ bookingId: bB, driverId: OMAR, cents: 40 }]);
    expect(await bal(c, p)).toEqual({ w: '0.60', h: '0.00' });
    expect(await recovery(c, bB)).toEqual(['0.60', '0.40']);
    const none = await topup(c, p, '3.00'); // no debt left: nothing recovered
    expect(none.recovered).toEqual([]);
    expect(await bal(c, p)).toEqual({ w: '3.60', h: '0.00' });
    await checksClean(c);
  }));

  test('a small top-up goes to the oldest booking first', () => t(async c => {
    const { p, bA } = await indebted(c);
    const res = await topup(c, p, '0.50');
    expect(res.recovered).toEqual([{ bookingId: bA, driverId: LAYLA, cents: 50 }]);
    expect(await bal(c, p)).toEqual({ w: '-1.90', h: '0.00' });
    await checksClean(c);
  }));

  test('a rejected top-up recovers nothing', () => t(async c => {
    const { p } = await indebted(c);
    const id = await wallet.submitTopup(c, { userId: p, amountCents: 500, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' });
    await wallet.rejectTopup(c, id, FINANCE, 'bad proof');
    expect(await bal(c, p)).toEqual({ w: '-2.40', h: '0.00' });
    await checksClean(c);
  }));

  test('a normal top-up (non-negative balance) recovers nothing', () => t(async c => {
    const p = await newUser(c);
    expect((await fund(c, p, '4.00')).recovered).toEqual([]);
    const res = await topup(c, p, '2.00');
    expect(res.recovered).toEqual([]);
    expect(await bal(c, p)).toEqual({ w: '6.00', h: '0.00' });
    await checksClean(c);
  }));
});

describe('withdrawals', () => {
  const req = (c, userId, amount, isApprovedDriver) => wallet.requestWithdrawal(c, { userId, amountCents: money(amount), payoutName: 'Test Name', payoutAlias: 'test@cliq', isApprovedDriver, now: new Date(T) });

  test('a passenger with 5.00 available can withdraw 4.00 but not 4.01 (D = 1.00 stays)', () => t(async c => {
    const ok = await newUser(c); await fund(c, ok, '5.00');
    const id = await req(c, ok, '4.00', false);
    expect(id).toEqual(expect.any(Number));
    expect(await bal(c, ok)).toEqual({ w: '5.00', h: '4.00' });
    expect((await rows(c, 'id = ?', [id]))[0]).toEqual({ user_id: ok, type: 'withdrawal', amount: '-4.00', status: 'pending' });
    const no = await newUser(c); await fund(c, no, '5.00');
    expect(await req(c, no, '4.01', false)).toBeNull();
    expect(await bal(c, no)).toEqual({ w: '5.00', h: '0.00' });
    await checksClean(c);
  }));

  test('the available balance already excludes holds: 5.00 with one booking held leaves 3.00 withdrawable', () => t(async c => {
    const p = await newUser(c); await fund(c, p, '5.00');
    await newBooking(c, await newRide(c, LAYLA), p);
    expect(await req(c, p, '3.01', false)).toBeNull();
    expect(await req(c, p, '3.00', false)).not.toBeNull();
    await checksClean(c);
  }));

  test('an approved driver can withdraw the full 5.00', () => t(async c => {
    const d = await newUser(c); await fund(c, d, '5.00');
    expect(await req(c, d, '5.00', true)).not.toBeNull();
    expect(await bal(c, d)).toEqual({ w: '5.00', h: '5.00' });
    expect(await req(c, d, '0.01', true)).toBeNull(); // nothing left
    await checksClean(c);
  }));

  test('completing lowers both the balance and the hold', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '8.00');
    const id = await req(c, u, '4.00', false);
    expect(await wallet.completeWithdrawal(c, id, FINANCE)).toBe(true);
    expect(await bal(c, u)).toEqual({ w: '4.00', h: '0.00' });
    const [[row]] = await c.query('SELECT status, processed_by FROM wallet_transaction WHERE id = ?', [id]);
    expect(row).toEqual({ status: 'completed', processed_by: FINANCE });
    expect(await wallet.completeWithdrawal(c, id, FINANCE)).toBe(false); // only once
    expect(await bal(c, u)).toEqual({ w: '4.00', h: '0.00' });
    await checksClean(c);
  }));

  test('rejecting restores the hold, needs a note, and works once', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '8.00');
    const id = await req(c, u, '4.00', false);
    await expect(wallet.rejectWithdrawal(c, id, FINANCE, ' ')).rejects.toThrow(RangeError);
    expect(await wallet.rejectWithdrawal(c, id, FINANCE, 'Payout alias is wrong')).toBe(true);
    expect(await bal(c, u)).toEqual({ w: '8.00', h: '0.00' });
    expect(await wallet.rejectWithdrawal(c, id, FINANCE, 'again')).toBe(false);
    expect(await wallet.completeWithdrawal(c, id, FINANCE)).toBe(false);
    expect((await rows(c, 'id = ?', [id]))[0].status).toBe('rejected');
    await checksClean(c);
  }));

  test('a suspended user, a user in debt and a top-up row cannot be used', () => t(async c => {
    const s = await newUser(c); await fund(c, s, '9.00'); await userRepo.setStatus(c, s, 'suspended');
    expect(await req(c, s, '1.00', false)).toBeNull();
    const topupId = await wallet.submitTopup(c, { userId: s, amountCents: 100, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' });
    expect(await wallet.completeWithdrawal(c, topupId, FINANCE)).toBe(false);
    expect(await wallet.rejectWithdrawal(c, topupId, FINANCE, 'x')).toBe(false);
    expect(await req(c, 999999, '1.00', false)).toBeNull();
  }));
});

describe('reversal', () => {
  async function compensation(c) {
    const p = await newUser(c); await fund(c, p, '2.00');
    const b = await newBooking(c, await newRide(c, OMAR), p, { status: 'accepted' });
    await setBooking(c, b, { status: 'cancelled' });
    await wallet.payCompensation(c, { driverId: OMAR, passengerId: p, bookingId: b });
        const ids = (await c.query('SELECT id, user_id FROM wallet_transaction WHERE booking_id = ? ORDER BY id', [b]))[0];
    return { p, b, driverTx: ids[0].id, passengerTx: ids[1].id };
  }

  test('reversing a compensation restores both users; reversing it again gives CONFLICT', () => t(async c => {
    const { p, driverTx, passengerTx } = await compensation(c);
    const driverAfterComp = await bal(c, OMAR);
    expect(await bal(c, p)).toEqual({ w: '3.00', h: '0.00' });
    await wallet.reverse(c, { txId: driverTx, adminId: 2, note: 'Cancellation was not late', now: new Date(T) });
    const r2 = await wallet.reverse(c, { txId: passengerTx, adminId: 2, note: 'Cancellation was not late', now: new Date(T) });
    expect(await bal(c, p)).toEqual({ w: '2.00', h: '0.00' });
    expect((await bal(c, OMAR)).w).toBe((Number(driverAfterComp.w) + 1).toFixed(2));
    const [[rev]] = await c.query('SELECT user_id, type, amount, status, reverses_id, processed_by, note FROM wallet_transaction WHERE id = ?', [r2]);
    expect(rev).toEqual({ user_id: p, type: 'reversal', amount: '-1.00', status: 'completed', reverses_id: passengerTx, processed_by: 2, note: 'Cancellation was not late' });
    await expect(wallet.reverse(c, { txId: passengerTx, adminId: 2, note: 'again' })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_wt_reverses' });
    expect(await bal(c, p)).toEqual({ w: '2.00', h: '0.00' }); // the failed second reversal moved no money
    await checksClean(c);
  }));

  test('only completed rows that are not reversals can be reversed, and a note is required', () => t(async c => {
    const u = await newUser(c);
    const pending = await wallet.submitTopup(c, { userId: u, amountCents: 500, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' });
    await expect(wallet.reverse(c, { txId: pending, adminId: 2, note: 'x' })).rejects.toMatchObject({ code: 'NOT_REVERSIBLE' });
    await wallet.rejectTopup(c, pending, FINANCE, 'bad');
    await expect(wallet.reverse(c, { txId: pending, adminId: 2, note: 'x' })).rejects.toMatchObject({ code: 'NOT_REVERSIBLE' });
    await fund(c, u, '3.00');
    const [[done]] = await c.query("SELECT id FROM wallet_transaction WHERE user_id = ? AND status = 'completed'", [u]);
    await expect(wallet.reverse(c, { txId: done.id, adminId: 2, note: '' })).rejects.toThrow(RangeError);
    const rev = await wallet.reverse(c, { txId: done.id, adminId: 2, note: 'Wrong user topped up' });
    await expect(wallet.reverse(c, { txId: rev, adminId: 2, note: 'undo the undo' })).rejects.toMatchObject({ code: 'NOT_REVERSIBLE' });
    await expect(wallet.reverse(c, { txId: 999999, adminId: 2, note: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await bal(c, u)).toEqual({ w: '0.00', h: '0.00' });
    await checksClean(c);
  }));

  test('a reversal can push a balance below zero; checks.sql still holds because the ledger agrees', () => t(async c => {
    const u = await newUser(c); await fund(c, u, '2.00');
    const [[done]] = await c.query("SELECT id FROM wallet_transaction WHERE user_id = ? AND status = 'completed'", [u]);
    await wallet.requestWithdrawal(c, { userId: u, amountCents: 100, payoutName: 'N', payoutAlias: 'a', isApprovedDriver: true });
    await wallet.completeWithdrawal(c, (await c.query("SELECT id FROM wallet_transaction WHERE user_id = ? AND type = 'withdrawal'", [u]))[0][0].id, FINANCE);
    await wallet.reverse(c, { txId: done.id, adminId: 2, note: 'Wrong transfer' });
    expect(await bal(c, u)).toEqual({ w: '-1.00', h: '0.00' });
    await checksClean(c);
  }));
});

describe('lists', () => {
  test('listForUser returns the ledger newest first; the seeded ledger can be read', () => t(async c => {
    const u = await newUser(c);
    await wallet.post(c, { userId: u, type: 'compensation', amountCents: 100, now: new Date('2031-01-01T00:00:00Z') });
    await wallet.post(c, { userId: u, type: 'compensation', amountCents: 200, now: new Date('2031-01-02T00:00:00Z') });
    const list = await wallet.listForUser(c, u);
    expect(list.map(r => r.amount)).toEqual(['2.00', '1.00']);
    expect(await wallet.listForUser(c, u, { limit: 1, offset: 1 })).toHaveLength(1);
    const dana = await wallet.listForUser(c, 7);
    expect(dana.map(r => r.type)).toEqual(['topup', 'fare', 'deposit_forfeit', 'topup']); // newest first: the recovery top-up, the default, the first top-up
  }));

  test('queue lists pending top-ups and withdrawals oldest first, with the user details', () => t(async c => {
    const topups = await wallet.queue(c, 'topup');
    expect(topups.map(r => r.id)).toEqual([34]); // the seeded pending top-up (Khaled)
    expect(topups[0]).toMatchObject({ user_id: 4, full_name: 'Khaled Mansour', phone: '+962791000004', amount: '10.00', cliq_reference: 'CQ-100009' });
    const wd = await wallet.queue(c, 'withdrawal');
    expect(wd.map(r => r.id)).toEqual([31]); // Sara's
    expect(wd[0]).toMatchObject({ payout_name: 'Sara Khalil', amount: '-4.00' });
    const u = await newUser(c);
    const first = await wallet.submitTopup(c, { userId: u, amountCents: 100, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p', now: new Date('2000-01-01T00:00:00Z') });
    expect((await wallet.queue(c, 'topup')).map(r => r.id)).toEqual([first, 34]);
    await wallet.approveTopup(c, first, FINANCE);
    expect((await wallet.queue(c, 'topup')).map(r => r.id)).toEqual([34]);
    await expect(wallet.queue(c, 'fare')).rejects.toThrow(RangeError);
  }));
});

describe('seeded data stays consistent through the repo', () => {
  test('checks.sql passes on the seed, and reversing a seeded row is refused where it should be', () => t(async c => {
    await checksClean(c);
    await expect(wallet.reverse(c, { txId: 34, adminId: 2, note: 'pending' })).rejects.toMatchObject({ code: 'NOT_REVERSIBLE' }); // pending top-up
    await expect(wallet.reverse(c, { txId: 20, adminId: 2, note: 'x' })).rejects.toMatchObject({ code: 'NOT_REVERSIBLE' }); // a reversal
    await expect(wallet.reverse(c, { txId: 19, adminId: 2, note: 'x' })).rejects.toMatchObject({ code: 'CONFLICT' }); // already reversed by row 21
    const ok = await wallet.reverse(c, { txId: 17, adminId: 2, note: 'Support decision' }); // Sara's compensation, not reversed yet
    expect(ok).toEqual(expect.any(Number));
    await checksClean(c);
  }));
});

describe('concurrency (real parallel connections, committed data)', () => {
  async function committedUser(balance, held = '0.00') {
    const [r] = await pool.query("INSERT INTO `user` (full_name, phone, password_hash, status, wallet_balance, held_balance) VALUES ('Parallel', ?, ?, 'active', ?, ?)", [phone(), H, balance, held]);
    return r.insertId;
  }

  test('5 parallel hold(1.00) calls with 1.50 available: exactly 1 succeeds', async () => {
    const u = await committedUser('1.50');
    const results = await Promise.all(Array.from({ length: 5 }, () => withTransaction(pool, c => wallet.hold(c, u, 100))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await pool.query('SELECT held_balance FROM `user` WHERE id = ?', [u]))[0][0].held_balance).toBe('1.00');
  });

  test('3 parallel 4.00 withdrawals with 10.00 available: exactly 2 succeed (driver and passenger)', async () => {
    for (const isApprovedDriver of [true, false]) {
      const u = await committedUser('10.00');
      const results = await Promise.all(Array.from({ length: 3 }, () => withTransaction(pool, c =>
        wallet.requestWithdrawal(c, { userId: u, amountCents: 400, payoutName: 'N', payoutAlias: 'a', isApprovedDriver }))));
      expect(results.filter(r => r !== null)).toHaveLength(2);
      const [[row]] = await pool.query("SELECT held_balance, (SELECT COUNT(*) FROM wallet_transaction WHERE user_id = ? AND type = 'withdrawal') AS rows_written FROM `user` WHERE id = ?", [u, u]);
      expect(row).toEqual({ held_balance: '8.00', rows_written: 2 });
    }
  });

  test('2 parallel approvals of the same top-up credit the balance exactly once', async () => {
    const u = await committedUser('0.00');
    const id = await wallet.submitTopup(pool, { userId: u, amountCents: 1000, cliqReference: ref(), cliqTransferAt: new Date(T), proofPath: 'p' });
    const results = await Promise.all([1, 2, 3].map(() => withTransaction(pool, c => wallet.approveTopup(c, id, FINANCE))));
    expect(results.filter(r => r !== null)).toHaveLength(1);
    expect((await pool.query('SELECT wallet_balance FROM `user` WHERE id = ?', [u]))[0][0].wallet_balance).toBe('10.00');
  });

  test('parallel completion of the same withdrawal takes the money once', async () => {
    const u = await committedUser('6.00');
    const id = await withTransaction(pool, c => wallet.requestWithdrawal(c, { userId: u, amountCents: 400, payoutName: 'N', payoutAlias: 'a', isApprovedDriver: true }));
    const results = await Promise.all([1, 2, 3].map(() => withTransaction(pool, c => wallet.completeWithdrawal(c, id, FINANCE))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [u]))[0][0]).toEqual({ wallet_balance: '2.00', held_balance: '0.00' });
  });

  test('2 parallel fare charges that cannot both be paid: exactly 1 succeeds and held never exceeds the balance', async () => {
    // wallet 3.00, held 2.00 (a deposit for each booking), fares 1.60 each. After the first payment: wallet 1.40, held 1.00,
    // available 0.40, so the second (needs 0.40 + 1.00 deposit >= 1.60) must fail.
    const p = await committedUser('3.00', '2.00');
    const [rideRow] = (await pool.query('SELECT id FROM ride WHERE driver_id = 1 LIMIT 1'))[0];
    const bookings = [];
    for (let i = 0; i < 2; i++) {
      const [r] = await pool.query(
        `INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, accepted_at, completed_at, fare, payment_status)
         VALUES (?, ?, 'p', ST_GeomFromText('POINT(35.91 31.91)', 4326, 'axis-order=long-lat'), 'd', ST_GeomFromText('POINT(35.94 31.94)', 4326, 'axis-order=long-lat'), 5, 'wallet', 'completed', '2026-12-01 08:00:00', '2026-12-01 09:00:00', 1.60, 'unpaid')`,
        [rideRow.id, p]);
      bookings.push(r.insertId);
    }
    const results = await Promise.all(bookings.map(b => withTransaction(pool, c => wallet.chargeFare(c, { passengerId: p, driverId: LAYLA, bookingId: b, fareCents: 160 }))));
    expect(results.filter(Boolean)).toHaveLength(1);
    const [[u]] = await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [p]);
    expect(u).toEqual({ wallet_balance: '1.40', held_balance: '1.00' });
  });
});
