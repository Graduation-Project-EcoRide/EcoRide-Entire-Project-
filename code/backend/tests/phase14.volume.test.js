// Phase 14: the volume loader and the timing script. The full 2,000-user load is run by hand (npm run db:volume); these tests check the safety
// rules, that the generated data is consistent for several seeds, and that a small real load passes checks.sql.
const path = require('path');
const { spawnSync } = require('child_process');
const mysql = require('mysql2/promise');
const { appConfig } = require('../scripts/lib');
const volume = require('../scripts/load-volume');
const timing = require('../scripts/time-queries');
const S = require('./helpers/scenario');

const BACKEND = path.resolve(__dirname, '..');
const run = (script, args, env = {}) => spawnSync(process.execPath, [path.join(BACKEND, 'scripts', script), ...args], { cwd: BACKEND, encoding: 'utf8', env: { ...process.env, ...env } });
// Tests that try to point a script at the REAL database run it with an unreachable port: the script must refuse before it connects, and if a
// guard ever broke, the command would fail to connect instead of touching any data.
const NO_DATABASE = { DB_PORT: '1' };
const D = 100;
const NOW = new Date('2026-12-01T12:00:00Z');
const BASE = { userId: 1000, rideId: 1000, bookingId: 1000, txId: 1000, passwordHash: 'x'.repeat(60), now: NOW };
const small = (seed, over = {}) => volume.generate({ ...volume.DEFAULTS, users: 80, drivers: 16, rides: 120, bookings: 260, seed, ...over }, BASE);

let conn;
beforeAll(async () => { conn = await mysql.createConnection({ ...appConfig(), database: 'ecoride_test', timezone: 'Z' }); });
// the real load commits rows, so the test database is rebuilt when this file finishes
afterAll(async () => {
  await conn.end();
  const r = run('reset-db.js', ['ecoride_test', '--seed']);
  if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
});

describe('safety', () => {
  test('both scripts refuse every database except ecoride_test', () => {
    for (const name of ['ecoride', 'mysql', 'information_schema', 'ecoride_test2']) {
      expect(() => volume.assertTestDatabase(name)).toThrow();
      expect(() => timing.parseArgs([name])).toThrow();
    }
    expect(() => volume.assertTestDatabase('ecoride_test')).not.toThrow();
    expect(timing.parseArgs(['ecoride_test']).db).toBe('ecoride_test');
  });

  test('from the command line, "ecoride" is refused before any connection is made', () => {
    const load = run('load-volume.js', ['ecoride'], NO_DATABASE);
    expect(load.status).toBe(1);
    expect(load.stderr).toMatch(/only works on ecoride_test/);
    const time = run('time-queries.js', ['ecoride'], NO_DATABASE);
    expect(time.status).toBe(1);
    expect(time.stderr).toMatch(/only works on ecoride_test/);
    expect(run('load-volume.js', [], NO_DATABASE).status).toBe(1);
    expect(run('load-volume.js', ['ecoride_test', '--bogus'], NO_DATABASE).status).toBe(1);
  });

  test('options are parsed', () => {
    expect(volume.parseArgs(['ecoride_test', '--users=50', '--drivers=10', '--rides=20', '--bookings=40', '--seed=3', '--no-checks'])).toEqual({
      db: 'ecoride_test', options: { users: 50, drivers: 10, rides: 20, bookings: 40, seed: 3 }, checks: false });
    expect(timing.parseArgs(['ecoride_test', '--runs=5', '--target=100', '--write'])).toMatchObject({ runs: 5, target: 100, write: true });
    expect(volume.DEFAULTS).toEqual({ users: 2000, drivers: 400, rides: 6000, bookings: 15000, seed: 42 }); // the document's scale
  });

  test('percentiles use the nearest rank: the p95 of 20 runs is the 19th smallest', () => {
    const sorted = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(timing.percentile(sorted, 0.95)).toBe(19);
    expect(timing.percentile(sorted, 0.5)).toBe(10);
    expect(timing.percentile([5], 0.95)).toBe(5);
  });
});

describe('the generated data is consistent (checked in memory, for several seeds)', () => {
  const live = ['pending', 'accepted', 'on_board'];
  test.each([1, 2, 3, 7, 42])('seed %i: the sizes are as asked, balances equal the ledger, holds equal the bookings, seats equal the bookings', seed => {
    const data = small(seed);
    expect(data.users).toHaveLength(80);
    expect(data.profiles).toHaveLength(16);
    expect(data.documents).toHaveLength(48);
    expect(data.rides).toHaveLength(120);
    expect(data.bookings).toHaveLength(260);

    const wallet = new Map(data.users.map(u => [u.id, 0]));
    for (const t of data.ledger) if (t.status === 'completed') wallet.set(t.user_id, wallet.get(t.user_id) + t.cents);
    for (const u of data.users) expect({ id: u.id, wallet: u.wallet }).toEqual({ id: u.id, wallet: wallet.get(u.id) });

    const held = new Map(data.users.map(u => [u.id, 0]));
    for (const b of data.bookings) if (live.includes(b.status) || (b.status === 'completed' && ['unpaid', 'disputed'].includes(b.payment_status))) held.set(b.passenger.id, held.get(b.passenger.id) + D);
    for (const u of data.users) expect({ id: u.id, held: u.held }).toEqual({ id: u.id, held: held.get(u.id) });

    for (const r of data.rides) {
      const taken = r.bookings.filter(b => ['accepted', 'on_board', 'completed', 'no_show'].includes(b.status)).length;
      expect(r.seats_available).toBe(r.seats - taken);
      if (r.status === 'full') expect(r.seats_available).toBe(0);
      if (r.status === 'available') expect(r.seats_available).toBeGreaterThan(0);
      expect(new Set(r.bookings.map(b => b.passenger.id)).size).toBe(r.bookings.length); // one booking per passenger per ride
      expect(r.bookings.some(b => b.passenger.id === r.driver.id)).toBe(false); // nobody rides their own ride
      const completed = r.bookings.filter(b => b.status === 'completed');
      const commissions = data.ledger.filter(t => t.type === 'commission' && t.ride_id === r.id);
      expect(commissions).toHaveLength(r.status === 'completed' && completed.length ? 1 : 0);
      expect(r.route.length).toBeGreaterThanOrEqual(3);
      expect(r.route.length).toBeLessThanOrEqual(6);
    }
  });

  test.each([1, 4, 42])('seed %i: each booking state has exactly the ledger rows the ledger rules give it', seed => {
    const data = volume.generate({ ...volume.DEFAULTS, users: 200, drivers: 40, rides: 600, bookings: 1400, seed }, BASE);
    const rowsOf = id => data.ledger.filter(t => t.booking_id === id);
    const seen = { walletPaid: 0, cashNoRows: 0, defaulted: 0, noShow: 0, other: 0 };
    for (const b of data.bookings) {
      const rows = rowsOf(b.id), driver = b.ride.driver.id, p = b.passenger.id;
      if (b.status === 'completed' && b.payment_status === 'paid' && b.method === 'wallet') {
        expect(rows.map(r => [r.user_id, r.type, r.cents]).sort()).toEqual(b.fare > 0 ? [[p, 'fare', -b.fare], [driver, 'fare', b.fare]].sort() : []); // the passenger pays, the driver is paid, equal amounts
        seen.walletPaid++;
      } else if (b.status === 'completed' && b.method === 'cash' && b.payment_status !== 'defaulted') {
        expect(rows).toEqual([]); // cash that is paid, unpaid or disputed moves no money in the wallet
        seen.cashNoRows++;
      } else if (b.status === 'completed' && b.payment_status === 'defaulted') {
        const forfeits = rows.filter(r => r.type === 'deposit_forfeit').map(r => [r.user_id, r.cents]).sort();
        expect(forfeits).toEqual([[p, -D], [driver, D]].sort()); // the deposit goes to the driver
        const fares = rows.filter(r => r.type === 'fare');
        expect(fares.map(r => [r.user_id, r.cents])).toEqual(b.fare > D ? [[p, -(b.fare - D)]] : []); // the passenger is charged the fare minus the deposit; the driver is not credited
        seen.defaulted++;
      } else if (b.status === 'no_show') {
        expect(rows.map(r => [r.user_id, r.type, r.cents]).sort()).toEqual([[p, 'deposit_forfeit', -D], [driver, 'deposit_forfeit', D]].sort());
        seen.noShow++;
      } else { expect(rows).toEqual([]); seen.other++; } // pending, accepted, rejected, expired, cancelled, on board: nothing in the ledger yet
    }
    for (const k of ['walletPaid', 'cashNoRows', 'defaulted', 'noShow']) expect(seen[k]).toBeGreaterThan(0);
  });

  test('the same seed gives the same data, a different seed gives different data', () => {
    const summary = d => JSON.stringify([d.rides.map(r => [r.status, r.seats, r.km]), d.bookings.map(b => [b.status, b.method, b.fare]), d.ledger.length]);
    expect(summary(small(5))).toBe(summary(small(5)));
    expect(summary(small(5))).not.toBe(summary(small(6)));
  });

  test('every state the document describes appears at a reasonable size', () => {
    const data = volume.generate({ ...volume.DEFAULTS, users: 400, drivers: 80, rides: 1200, bookings: 3000 }, BASE);
    const count = (rows, key) => rows.reduce((m, r) => ({ ...m, [r[key]]: (m[r[key]] || 0) + 1 }), {});
    const rides = count(data.rides, 'status'), bookings = count(data.bookings, 'status'), pay = count(data.bookings.filter(b => b.status === 'completed'), 'payment_status');
    for (const s of ['available', 'full', 'completed', 'cancelled', 'expired']) expect(rides[s]).toBeGreaterThan(0);
    for (const s of ['pending', 'accepted', 'rejected', 'expired', 'cancelled', 'no_show', 'completed']) expect(bookings[s]).toBeGreaterThan(0);
    for (const s of ['paid', 'unpaid', 'disputed', 'defaulted']) expect(pay[s]).toBeGreaterThan(0);
    for (const type of ['topup', 'fare', 'commission', 'deposit_forfeit']) expect(data.ledger.some(t => t.type === type)).toBe(true);
    expect(data.bookings.some(b => b.status === 'completed' && b.km_at_dropoff === null)).toBe(true); // the O5 fallback
    expect(data.bookings.length).toBe(3000);
  });

  test('departures spread over 60 days, around Amman', () => {
    const data = small(9, { rides: 300, bookings: 500 });
    const days = data.rides.map(r => (r.departure.getTime() - NOW.getTime()) / 86400000);
    expect(Math.min(...days)).toBeGreaterThanOrEqual(-45.01);
    expect(Math.max(...days)).toBeLessThanOrEqual(15.01);
    for (const r of data.rides) for (const [lng, lat] of r.route) { expect(lng).toBeGreaterThan(35.79); expect(lng).toBeLessThan(36.01); expect(lat).toBeGreaterThan(31.84); expect(lat).toBeLessThan(32.06); }
  });
});

describe('a real load into ecoride_test', () => {
  test('a small load goes in, checks.sql passes, and loading twice is refused', async () => {
    await run('reset-db.js', ['ecoride_test', '--seed']);
    const summary = await volume.loadVolume(conn, { users: 120, drivers: 24, rides: 150, bookings: 320, seed: 11 }, new Date());
    expect(summary).toMatchObject({ users: 120, drivers: 24, documents: 72, rides: 150, bookings: 320 });
    expect(summary.ledgerRows).toBeGreaterThan(120);
    await S.checksClean(conn, expect);
    const [[counts]] = await conn.query('SELECT (SELECT COUNT(*) FROM `user`) AS users, (SELECT COUNT(*) FROM ride) AS rides, (SELECT COUNT(*) FROM booking) AS bookings');
    expect(counts).toEqual({ users: 130, rides: 160, bookings: 336 }); // the seed's 10 / 10 / 16 plus the load
    await expect(volume.loadVolume(conn, { users: 10, drivers: 2, rides: 5, bookings: 10 })).rejects.toThrow(/already loaded/);
  });

  test('the loaded data works with the application code: searches, reports and a job run on it', async () => {
    const { createPool } = require('../src/db/pool');
    const config = require('../src/config');
    const pool = createPool(config.db.testName);
    try {
      const reportRepo = require('../src/db/reportRepo');
      const completed = await reportRepo.completedRides(pool, new Date('2000-01-01Z'), new Date('2100-01-01Z'));
      expect(completed.total).toBeGreaterThan(5); // more than the seed's 5
      expect((await reportRepo.revenue(pool, new Date('2000-01-01Z'), new Date('2100-01-01Z'))).ridesCharged).toBeGreaterThan(5);
      const jobs = require('../src/jobs');
      const res = await jobs.expireRequests(pool, new Date(Date.now() + 40 * 86400000)); // far enough that every request is due
      expect(res.affected).toBeGreaterThan(0);
      await S.checksClean(pool, expect); // the job left everything consistent on loaded data
    } finally { await pool.end(); }
  });
});
