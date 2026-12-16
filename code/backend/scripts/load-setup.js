// Prepares the k6 load test of the API (NFR02, backend phase B28). It REFUSES any database except ecoride_test.
//   node scripts/load-setup.js ecoride_test
// Run it on the volume data:  npm run db:reset -- ecoride_test --seed && npm run db:volume && npm run load:setup
//
// It creates, through the real repositories (so every balance and every ledger row is consistent):
//   - 100 active passengers +96278900NNNN with 50.00 JOD each (a completed top-up with the reference LOAD-<n>),
//   - 20 approved drivers +96278901NNNN with 10 rides each, 200 in all, departing TOMORROW (Jordan time) along 10 corridors across Amman, 3 seats each,
// and writes
//   load/tokens.json    one signed user token per passenger (git-ignored: it holds working tokens),
//   load/searches.json  { date, pairs }: the Jordan date to search and 50 pickup / drop-off pairs that match those rides.
// Run it again only after resetting the database: the phone numbers must not exist yet.
const fs = require('fs');
const path = require('path');
const { appConfig: serverConfig } = require('../src/config/app');
const { createPool } = require('../src/db/pool');
const { createTokens } = require('../src/lib/tokens');
const { ammanToday, ammanDayRange } = require('../src/lib/time');
const password = require('../src/lib/password');
const userRepo = require('../src/db/userRepo');
const rideRepo = require('../src/db/rideRepo');
const walletRepo = require('../src/db/walletRepo');
const { assertAllowedDatabase } = require('./lib');

const PASSENGERS = 100, DRIVERS = 20, RIDES_PER_DRIVER = 10, CORRIDORS = 10, PAIRS = 50;
const FINANCE = 3; // the seeded Finance admin approves the top-ups
const HOUR = 3600 * 1000, MIN = 60 * 1000, DAY = 24 * HOUR;
const AMMAN = { lngMin: 35.82, lngMax: 35.98, latMin: 31.88, latMax: 32.03 };
const OUT = path.join(__dirname, '..', 'load');

function assertTestDatabase(name) {
  assertAllowedDatabase(name);
  if (name !== 'ecoride_test') throw new Error(`load-setup only works on ecoride_test (got "${name}")`);
}

function rng(seed) { // mulberry32: the same seed always gives the same data
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const toRad = x => (x * Math.PI) / 180;
const haversineKm = ([lng1, lat1], [lng2, lat2]) => {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};
const routeKm = route => route.slice(1).reduce((s, p, i) => s + haversineKm(route[i], p), 0);
function pointAt(route, fraction) { // the point `fraction` (0 to 1) of the way along the route
  let want = fraction * routeKm(route);
  for (let i = 1; i < route.length; i++) {
    const seg = haversineKm(route[i - 1], route[i]);
    if (want <= seg || i === route.length - 1) {
      const f = seg === 0 ? 0 : Math.min(want / seg, 1);
      return [route[i - 1][0] + (route[i][0] - route[i - 1][0]) * f, route[i - 1][1] + (route[i][1] - route[i - 1][1]) * f];
    }
    want -= seg;
  }
  return route[route.length - 1];
}
const round6 = n => Math.round(n * 1e6) / 1e6;

async function main() {
  const dbName = process.argv[2];
  assertTestDatabase(dbName);
  const pool = createPool(dbName);
  const rand = rng(2026);
  const between = (a, b) => a + rand() * (b - a);

  const [[existing]] = await pool.query("SELECT COUNT(*) AS n FROM `user` WHERE phone LIKE '+9627890%'");
  if (Number(existing.n) > 0) throw new Error('The load users exist already. Reset the database first: npm run db:reset -- ecoride_test --seed && npm run db:volume');

  const hash = await password.hash('Load@1234');
  const tokens = createTokens({ userSecret: serverConfig().jwtUserSecret, adminSecret: serverConfig().jwtAdminSecret });

  // 100 passengers, each with 50.00 JOD from a completed top-up
  const signed = [];
  for (let i = 1; i <= PASSENGERS; i++) {
    const { id } = await userRepo.createInactive(pool, { fullName: `Load Passenger ${i}`, phone: `+96278900${String(i).padStart(4, '0')}`, passwordHash: hash });
    await userRepo.activate(pool, id);
    await walletRepo.post(pool, { userId: id, type: 'topup', amountCents: 5000, cliqReference: `LOAD-${i}`, cliqTransferAt: new Date(Date.now() - DAY), proofPath: 'proofs/load.png', processedBy: FINANCE });
    const user = await userRepo.findById(pool, id);
    signed.push(tokens.signUserToken(user).token);
  }

  // 10 corridors across Amman: a start, two bent points and an end, 5 to 12 km
  const corridors = Array.from({ length: CORRIDORS }, () => {
    const start = [between(AMMAN.lngMin, AMMAN.lngMax), between(AMMAN.latMin, AMMAN.latMax)];
    let end;
    do { end = [between(AMMAN.lngMin, AMMAN.lngMax), between(AMMAN.latMin, AMMAN.latMax)]; } while (haversineKm(start, end) < 5 || haversineKm(start, end) > 12);
    const mid = f => [start[0] + (end[0] - start[0]) * f + between(-0.004, 0.004), start[1] + (end[1] - start[1]) * f + between(-0.004, 0.004)];
    return [start, mid(0.33), mid(0.66), end];
  });

  // 20 approved drivers, 10 rides each, tomorrow in Jordan time
  const tomorrow = ammanToday(new Date(Date.now() + DAY));
  const dayStart = ammanDayRange(tomorrow).startUtc.getTime();
  let rides = 0;
  for (let d = 1; d <= DRIVERS; d++) {
    const { id } = await userRepo.createInactive(pool, { fullName: `Load Driver ${d}`, phone: `+96278901${String(d).padStart(4, '0')}`, passwordHash: hash });
    await userRepo.activate(pool, id);
    await pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, ?, 'White', ?, 4, '2033-12-31')",
      [id, `LOAD-${d}`, d % 2 ? 'Nissan Leaf' : 'Toyota Prius', d % 2 ? 'electric' : 'hybrid']);
    for (let k = 0; k < RIDES_PER_DRIVER; k++) {
      const base = corridors[(d + k) % CORRIDORS];
      const route = base.map(([lng, lat]) => [round6(lng + between(-0.0004, 0.0004)), round6(lat + between(-0.0004, 0.0004))]); // each ride is a little different
      const departure = new Date(dayStart + 6 * HOUR + ((d * 7 + k * 53) % 17) * HOUR + ((d + k) % 4) * 15 * MIN); // between 06:00 and 22:45
      await rideRepo.create(pool, {
        driverId: id, start: { address: `Start ${d}-${k}`, coord: route[0] }, end: { address: `End ${d}-${k}`, coord: route[3] }, routeCoords: route, stops: [],
        departureAt: departure, estDurationMin: Math.max(10, Math.round(routeKm(route) / 40 * 60)), seats: 3 });
      rides++;
    }
  }

  // 50 searches: a pickup near the start and a drop-off near the end of a corridor (every ride of that corridor matches)
  const pairs = Array.from({ length: PAIRS }, (_, i) => {
    const corridor = corridors[i % CORRIDORS];
    const p = pointAt(corridor, between(0.08, 0.2)), q = pointAt(corridor, between(0.8, 0.92));
    return { pickup: { lng: round6(p[0] + between(-0.001, 0.001)), lat: round6(p[1] + between(-0.001, 0.001)) }, dropoff: { lng: round6(q[0] + between(-0.001, 0.001)), lat: round6(q[1] + between(-0.001, 0.001)) } };
  });

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'tokens.json'), JSON.stringify(signed));
  fs.writeFileSync(path.join(OUT, 'searches.json'), JSON.stringify({ date: tomorrow, pairs }, null, 1));
  console.log(`Created ${PASSENGERS} passengers, ${DRIVERS} drivers and ${rides} rides for ${tomorrow}; wrote load/tokens.json and load/searches.json.`);
  await pool.end();
}

main().catch(err => { console.error(err.message); process.exit(1); });
