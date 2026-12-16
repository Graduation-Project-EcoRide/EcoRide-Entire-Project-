// Times the hot database operations against the volume data (Phase 14). It REFUSES any database except ecoride_test.
//   node scripts/time-queries.js ecoride_test [--runs=20] [--target=300] [--write]
// Load the volume data first:  npm run db:reset -- ecoride_test --seed && node scripts/load-volume.js ecoride_test
//
// Each operation runs once to warm up and then `runs` times (default 20). The table shows min, median, p95 (nearest rank) and max in
// milliseconds. The target is p95 < 300 ms per DB call (NFR02/NFR06), which leaves room in the document's 3 s end-to-end goal. The operations that
// change data (accept, expirePending) run inside a transaction that is rolled back, so the data is the same for every run. --write saves the table
// to code/DataBase/performance.md. Exit code 1 if any operation is over the target.
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { DB_DIR, assertAllowedDatabase } = require('./lib');
const { parseLineWkt } = require('../src/db/geo');
const searchRepo = require('../src/db/searchRepo');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const reportRepo = require('../src/db/reportRepo');
const { searchRides } = require('../src/services/search');
const { carbonReport } = require('../src/services/carbon');

const DAY = 24 * 3600 * 1000;

function parseArgs(argv) {
  const out = { db: null, runs: 20, target: 300, write: false };
  for (const a of argv) {
    let m;
    if ((m = a.match(/^--runs=(\d+)$/))) out.runs = Number(m[1]);
    else if ((m = a.match(/^--target=(\d+)$/))) out.target = Number(m[1]);
    else if (a === '--write') out.write = true;
    else if (!a.startsWith('--') && !out.db) out.db = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!out.db) throw new Error('Usage: time-queries.js ecoride_test [--runs=20] [--target=300] [--write]');
  assertAllowedDatabase(out.db);
  if (out.db !== 'ecoride_test') throw new Error(`time-queries only works on ecoride_test (got "${out.db}")`);
  return out;
}

const ms = start => Number(process.hrtime.bigint() - start) / 1e6;
const percentile = (sorted, p) => sorted[Math.max(Math.ceil(p * sorted.length) - 1, 0)]; // nearest rank
const round = x => Math.round(x * 10) / 10;

// small seeded random generator so every run of this script asks the same questions
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pool = createPool(config.db.testName);
  const rand = rng(7);
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const now = new Date();
  try {
    // the questions we will ask, taken from the data itself
    const [[sizes]] = await pool.query('SELECT (SELECT COUNT(*) FROM `user`) AS users, (SELECT COUNT(*) FROM ride) AS rides, (SELECT COUNT(*) FROM booking) AS bookings, (SELECT COUNT(*) FROM wallet_transaction) AS ledger');
    if (sizes.rides < 1000) throw new Error('The volume data is not loaded. Run: node scripts/load-volume.js ecoride_test');
    const [availRides] = await pool.query(
      "SELECT id, driver_id, departure_at, est_duration_min, ST_AsText(route, 'axis-order=long-lat') AS wkt FROM ride WHERE status = 'available' AND departure_at > DATE_ADD(?, INTERVAL 2 HOUR) ORDER BY RAND(7) LIMIT 200", [now]);
    const [userIds] = await pool.query("SELECT id FROM `user` WHERE phone LIKE '+96277%' LIMIT 2000");
    const [rideIds] = await pool.query('SELECT id FROM ride ORDER BY RAND(8) LIMIT 500');
    const [pendingBookings] = await pool.query(
      "SELECT b.id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.status = 'pending' AND r.status = 'available' AND r.seats_available > 0 ORDER BY RAND(9) LIMIT 300");
    const query = r => {
      const route = parseLineWkt(r.wkt);
      const day = Math.floor(new Date(r.departure_at).getTime() / DAY) * DAY;
      return { pickup: route[0], dropoff: route[route.length - 1], dayStartUtc: new Date(day), dayEndUtc: new Date(day + DAY), now, excludeDriverId: r.driver_id + 1 };
    };

    const rolledBack = async fn => { // run fn(conn) inside a transaction that is rolled back; returns fn's value
      const c = await pool.getConnection();
      try { await c.beginTransaction(); return await fn(c); } finally { await c.rollback(); c.release(); }
    };
    let acceptIx = 0;
    const last30 = [new Date(now.getTime() - 30 * DAY), now];
    const ops = [
      ['search: spatial prefilter, one DB call (findCandidates)', async () => (await searchRepo.findCandidates(pool, query(pick(availRides)))).length],
      ['search: total with the Turf exact check (searchRides)', async () => (await searchRides(pool, query(pick(availRides)))).rides.length],
      ['pending requests of a passenger (countPendingByPassenger)', async () => bookingRepo.countPendingByPassenger(pool, pick(userIds).id)],
      ['pending requests of a ride (countPendingByRide)', async () => bookingRepo.countPendingByRide(pool, pick(rideIds).id)],
      ['overlap check (userHasOverlap)', async () => { const r = pick(availRides); const w = rideRepo.windowFor(new Date(r.departure_at), r.est_duration_min); return rideRepo.userHasOverlap(pool, pick(userIds).id, w.from, w.to); }],
      ['accept a request (accept, rolled back)', () => rolledBack(async c => { const id = pendingBookings[acceptIx++ % pendingBookings.length].id; const t = process.hrtime.bigint(); await bookingRepo.accept(c, id, now); return ms(t); }), true],
      ['expire pending requests (expirePending at now, rolled back)', () => rolledBack(async c => { const t = process.hrtime.bigint(); const ids = await bookingRepo.expirePending(c, now); return { ms: ms(t), rows: ids.length }; }), true],
      ['report: revenue, 30 days', async () => (await reportRepo.revenue(pool, ...last30)).ridesCharged],
      ['report: active users (12 months to now)', async () => reportRepo.activeUsers(pool, now)],
      ['report: completed rides, 30 days', async () => (await reportRepo.completedRides(pool, ...last30)).total],
      ['report: carbon inputs, 30 days (one DB call)', async () => (await reportRepo.carbonInputs(pool, ...last30)).length],
      ['report: carbon, 30 days with the calculation (carbonReport)', async () => (await carbonReport(pool, ...last30)).totals.rides],
    ];

    const results = [];
    for (const [label, fn, selfTimed] of ops) {
      await fn(); // warm up
      const times = []; let rows = null;
      for (let i = 0; i < args.runs; i++) {
        if (selfTimed) { const v = await fn(); times.push(typeof v === 'number' ? v : v.ms); if (typeof v === 'object') rows = v.rows; } // the transaction set-up and rollback are not part of the time
        else { const t = process.hrtime.bigint(); rows = await fn(); times.push(ms(t)); }
      }
      times.sort((a, b) => a - b);
      results.push({ label, min: round(times[0]), median: round(percentile(times, 0.5)), p95: round(percentile(times, 0.95)), max: round(times[times.length - 1]), rows });
    }

    const over = results.filter(r => r.p95 >= args.target);
    const lines = [
      `| Operation | min ms | median ms | p95 ms | max ms | result rows | under ${args.target} ms |`, '|---|---:|---:|---:|---:|---:|:---:|',
      ...results.map(r => `| ${r.label} | ${r.min} | ${r.median} | ${r.p95} | ${r.max} | ${r.rows ?? ''} | ${r.p95 < args.target ? 'yes' : '**NO**'} |`),
    ];
    const header = `Volume: ${sizes.users} users, ${sizes.rides} rides, ${sizes.bookings} bookings, ${sizes.ledger} ledger rows. ${args.runs} runs per operation after one warm-up, p95 by nearest rank.`;
    console.log(header + '\n\n' + lines.join('\n'));
    if (args.write) {
      const file = path.join(DB_DIR, 'performance.md');
      fs.writeFileSync(file, `# Query timings (generated by scripts/time-queries.js)\n\n${header}\nMeasured on ${now.toISOString().slice(0, 10)} against MySQL ${(await pool.query('SELECT VERSION() AS v'))[0][0].v}.\nTarget: p95 under ${args.target} ms per DB call (NFR02/NFR06).\n\n${lines.join('\n')}\n`);
      console.log(`\nSaved to ${file}`);
    }
    if (over.length) { console.error(`\n${over.length} operation(s) at or over ${args.target} ms: ${over.map(r => r.label).join('; ')}`); process.exitCode = 1; }
  } finally { await pool.end(); }
}

if (require.main === module) main().catch(err => { console.error('time-queries failed:', err.message); process.exit(1); });

module.exports = { parseArgs, percentile };
