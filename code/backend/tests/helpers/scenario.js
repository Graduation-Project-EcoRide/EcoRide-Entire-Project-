// Shared builders for the Phase 11 tests. They use the real repositories (Phases 6 to 10) to put a ride into a given state.
const fs = require('fs');
const path = require('path');
const userRepo = require('../../src/db/userRepo');
const walletRepo = require('../../src/db/walletRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const driverRepo = require('../../src/db/driverRepo');
const settingRepo = require('../../src/db/settingRepo');
const { parseChecks } = require('../../scripts/run-checks');

const LAYLA = 1, OMAR = 2, FINANCE = 3, SUPPORT = 2;
const MIN = 60 * 1000, HOUR = 60 * MIN;
const DEP = new Date('2031-06-01T10:00:00Z'); // departure used by every scenario
const NOW = new Date('2031-06-01T09:00:00Z');
const at = (base, ms) => new Date(base.getTime() + ms);
const PICKUP = [35.9066, 31.964], DROPOFF = [35.873, 32.014];
const ROUTE = [PICKUP, [35.895, 31.99], [35.888, 32.019], DROPOFF];
const place = (address, coord) => ({ address, coord });
let n = 0;
const phone = () => '+96279' + String(7500000 + ++n).slice(-7);
const ref = () => `S-${Date.now()}-${++n}`;

const checks = parseChecks(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'DataBase', 'checks.sql'), 'utf8'));
// expects checks.sql to find nothing wrong
async function checksClean(c, expect) {
  for (const ch of checks) expect({ check: ch.name, rows: (await c.query(ch.sql))[0] }).toEqual({ check: ch.name, rows: [] });
}

async function newUser(c, funds = '5.00') {
  const { id } = await userRepo.createInactive(c, { fullName: 'Scenario User', phone: phone(), passwordHash: 'x'.repeat(60) });
  await userRepo.activate(c, id);
  if (funds && Number(funds) > 0) {
    const tx = await walletRepo.submitTopup(c, { userId: id, amountCents: Math.round(Number(funds) * 100), cliqReference: ref(), cliqTransferAt: NOW, proofPath: 'p.png', now: NOW });
    await walletRepo.approveTopup(c, tx, FINANCE, NOW);
  }
  return id;
}

async function newRide(c, { driver = LAYLA, seats = 3, departureAt = DEP, est = 40 } = {}) {
  if (driver === OMAR) await driverRepo.rejectVehicleChange(c, OMAR); // the seed has a vehicle change waiting for Omar
  const id = await rideRepo.create(c, { driverId: driver, start: place('Start', PICKUP), end: place('End', DROPOFF), routeCoords: ROUTE, stops: [], departureAt, estDurationMin: est, seats });
  if (id === null) throw new Error('could not create the ride');
  return id;
}

// A passenger goes request -> accepted -> arrived (the deposit is held), through the real functions.
async function acceptPassenger(c, rideId, { passenger, method = 'wallet', plannedKm = 10, arrive = true } = {}) {
  const p = passenger || await newUser(c);
  if (!(await walletRepo.hold(c, p, walletRepo.DEPOSIT_CENTS))) throw new Error('hold failed');
  const id = await bookingRepo.createPending(c, { rideId, passengerId: p, pickup: place('Pickup', PICKUP), dropoff: place('Dropoff', DROPOFF), plannedKm, paymentMethod: method, now: at(NOW, -HOUR) });
  await bookingRepo.accept(c, id, at(NOW, -30 * MIN));
  if (arrive && (await bookingRepo.markArrived(c, id, PICKUP, at(DEP, -5 * MIN))) !== 1) throw new Error('could not arrive');
  return { id, passenger: p };
}
// ... and boards once the ride has started.
async function board(c, bookingId, kmAtPickup = '0.00') {
  if ((await bookingRepo.markOnBoard(c, bookingId, kmAtPickup)) !== 1) throw new Error('could not board');
}

// A started ride with the given riders on board, in the real order: accepted and arrived, the ride starts, then they board.
// `rate` changes the electric rate setting first (the ride copies it).
async function rideInProgress(c, riders, { rate, driver = LAYLA, seats = 3 } = {}) {
  if (rate) await settingRepo.update(c, 'rate_per_km_electric', rate);
  const rideId = await newRide(c, { driver, seats });
  const boarded = [];
  for (const r of riders) boarded.push(await acceptPassenger(c, rideId, r));
  if ((await rideRepo.start(c, rideId, DEP)) !== 1) throw new Error('could not start');
  for (let i = 0; i < riders.length; i++) await board(c, boarded[i].id, riders[i].kmAtPickup ?? '0.00');
  return { rideId, boarded };
}

const bal = async (c, id) => {
  const [[r]] = await c.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]);
  return { w: r.w, h: r.h };
};
const bookingRow = async (c, id) => (await c.query('SELECT * FROM booking WHERE id = ?', [id]))[0][0];
const ledger = async (c, where, params) => (await c.query(`SELECT user_id, type, amount, status FROM wallet_transaction WHERE ${where} ORDER BY id`, params))[0];

// A pool-shaped wrapper around ONE connection, for testing code that opens its own transactions (the scheduled jobs). Each "transaction" the
// code opens becomes a savepoint inside the caller's transaction, so everything the job does is still rolled back when the test ends.
function txPool(conn) {
  return {
    query: (...args) => conn.query(...args),
    getConnection: async () => ({
      query: (...args) => conn.query(...args),
      beginTransaction: async () => { await conn.query('SAVEPOINT job_tx'); },
      commit: async () => { await conn.query('RELEASE SAVEPOINT job_tx'); },
      rollback: async () => { await conn.query('ROLLBACK TO SAVEPOINT job_tx'); },
      release: () => {},
    }),
  };
}

module.exports = {
  txPool,
  LAYLA, OMAR, FINANCE, SUPPORT, MIN, HOUR, DEP, NOW, at, PICKUP, DROPOFF, ROUTE, place, phone, ref,
  checksClean, newUser, newRide, acceptPassenger, board, rideInProgress, bal, bookingRow, ledger,
};
