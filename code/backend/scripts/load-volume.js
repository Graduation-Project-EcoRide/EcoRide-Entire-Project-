// Loads volume data for performance testing (Phase 14). It REFUSES any database except ecoride_test.
//   node scripts/load-volume.js ecoride_test [--users=2000] [--drivers=400] [--rides=6000] [--bookings=15000] [--seed=42] [--no-checks]
// Run it on a freshly seeded test database:  npm run db:reset -- ecoride_test --seed
//
// It adds users (some approved drivers with their documents), rides over 60 days around Amman (routes of 3 to 6 points), bookings in
// realistic states, and the ledger rows that go with them. The data is generated as a consistent END STATE, not by replaying the app:
// every user's wallet_balance equals their completed ledger rows, held_balance equals the deposits their bookings hold, seats_available
// equals the seats taken, and every completed ride with a completed booking has its commission. checks.sql runs afterwards to prove it.
// The generator is seeded, so the same options always give the same data. Uses the least-privileged app user, never root.
const path = require('path');
const { spawnSync } = require('child_process');
const mysql = require('mysql2/promise');
const { appConfig, assertAllowedDatabase } = require('./lib');
const { computeFares } = require('../src/services/fare');
const { fromCents } = require('../src/db/money');

const DEFAULTS = { users: 2000, drivers: 400, rides: 6000, bookings: 15000, seed: 42 };
const D = 100; // the deposit, in cents
const COMMISSION = 10; // 0.10 JOD, the seeded commission_per_ride
const { RIDE_FEE_CAP_PERCENT } = require('../src/config/rules');
const DAY = 24 * 3600 * 1000, HOUR = 3600 * 1000, MIN = 60 * 1000;
const AMMAN = { lngMin: 35.80, lngMax: 36.00, latMin: 31.85, latMax: 32.05 };
const FINANCE = 3, VERIFIER = 4; // the seeded admins

function assertTestDatabase(name) {
  assertAllowedDatabase(name);
  if (name !== 'ecoride_test') throw new Error(`load-volume only works on ecoride_test (got "${name}")`);
}

// small seeded random generator (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const toRad = x => (x * Math.PI) / 180;
function haversineKm([lng1, lat1], [lng2, lat2]) {
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
const routeKm = route => route.slice(1).reduce((s, p, i) => s + haversineKm(route[i], p), 0);
// the point at `fraction` (0 to 1) of the way along the route
function pointAt(route, fraction) {
  const total = routeKm(route);
  let want = fraction * total;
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

// ---- SQL value helpers (all times are UTC) ----
const pad = n => String(n).padStart(2, '0');
const ts = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
const RAW = Symbol('raw');
const raw = sql => ({ [RAW]: sql });
const geo = ([lng, lat]) => raw(`ST_GeomFromText('POINT(${lng.toFixed(6)} ${lat.toFixed(6)})', 4326, 'axis-order=long-lat')`);
const line = route => raw(`ST_GeomFromText('LINESTRING(${route.map(([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`).join(', ')})', 4326, 'axis-order=long-lat')`);
function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'object' && v[RAW]) return v[RAW];
  if (v instanceof Date) return `'${ts(v)}'`;
  if (typeof v === 'number') return String(v);
  return mysql.escape(v);
}
async function insertRows(conn, table, columns, rows, chunk = 300) {
  for (let i = 0; i < rows.length; i += chunk) {
    const values = rows.slice(i, i + chunk).map(r => `(${columns.map(c => lit(r[c])).join(', ')})`).join(',\n');
    await conn.query(`INSERT INTO \`${table}\` (${columns.map(c => `\`${c}\``).join(', ')}) VALUES\n${values}`);
  }
}

// ---- the generator ----
function generate(opts, base) {
  const rand = rng(opts.seed);
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const between = (a, b) => a + rand() * (b - a);
  const int = (a, b) => Math.floor(between(a, b + 1));
  const chance = p => rand() < p;
  const now = base.now;

  let userId = base.userId, rideId = base.rideId, bookingId = base.bookingId, txId = base.txId;
  const users = [], profiles = [], documents = [], rides = [], bookings = [], ledger = [];

  // users; the first `drivers` of them are approved drivers
  for (let i = 0; i < opts.users; i++) {
    users.push({ id: userId++, full_name: `Volume User ${i}`, phone: `+96277${String(i).padStart(7, '0')}`, password_hash: base.passwordHash, photo_path: null, status: 'active',
      last_mode: i < opts.drivers ? 'driver' : 'passenger', wallet: 0, held: 0, failed_logins: 0, token_version: 0, device_token: null, created_at: new Date(now.getTime() - 60 * DAY) });
  }
  const drivers = users.slice(0, opts.drivers);
  for (const [i, u] of drivers.entries()) {
    const vehicleType = i % 2 === 0 ? 'electric' : 'hybrid';
    u.vehicleType = vehicleType;
    profiles.push({ user_id: u.id, driver_status: 'approved', plate_number: `VOL-${i}`, vehicle_model: vehicleType === 'electric' ? 'Nissan Leaf' : 'Toyota Prius', vehicle_color: pick(['White', 'Silver', 'Black', 'Blue']),
      vehicle_type: vehicleType, seat_capacity: 4, reverification_date: '2033-12-31', pending_vehicle: null });
    for (const [type, file, expiry] of [['driving_licence', 'driving_licence.jpg', '2035-01-01'], ['vehicle_licence', 'vehicle_licence.jpg', '2033-12-31'], ['insurance', 'insurance.jpg', null]]) {
      documents.push({ driver_id: u.id, type, file_path: `documents/${u.id}/${file}`, expiry_date: expiry, status: 'approved', reviewed_by: VERIFIER, reject_reason: null, submitted_at: new Date(now.getTime() - 60 * DAY) });
    }
  }
  const byId = new Map(users.map(u => [u.id, u]));

  // the ledger: add a row, and move the cached balance in step when it is completed
  const tx = row => {
    const r = { id: txId++, ride_id: null, booking_id: null, status: 'completed', cliq_reference: null, cliq_transfer_at: null, proof_path: null, payout_name: null, payout_alias: null,
      reverses_id: null, processed_by: null, note: null, ...row };
    ledger.push(r);
    if (r.status === 'completed') byId.get(r.user_id).wallet += r.cents;
    return r;
  };
  for (const u of users) { // everyone starts with a top-up of 50.00 approved by Finance
    tx({ user_id: u.id, type: 'topup', cents: 5000, cliq_reference: `VOL-${u.id}`, cliq_transfer_at: new Date(now.getTime() - 59 * DAY), proof_path: 'proofs/volume.png', processed_by: FINANCE, created_at: new Date(now.getTime() - 59 * DAY) });
  }

  // ---- rides ----
  for (let n = 0; n < opts.rides; n++) {
    const departure = new Date(Math.floor((now.getTime() + between(-45 * DAY, 15 * DAY)) / 1000) * 1000);
    const driver = pick(drivers);
    const est = int(10, 60);
    // a route of 3 to 6 points from a start to an end somewhere around Amman, bent a little between them
    const start = [between(AMMAN.lngMin, AMMAN.lngMax), between(AMMAN.latMin, AMMAN.latMax)];
    const end = [clamp(start[0] + between(-0.12, 0.12), AMMAN.lngMin, AMMAN.lngMax), clamp(start[1] + between(-0.12, 0.12), AMMAN.latMin, AMMAN.latMax)];
    const points = int(3, 6);
    const route = [start];
    for (let k = 1; k < points - 1; k++) {
      const f = k / (points - 1);
      route.push([start[0] + (end[0] - start[0]) * f + between(-0.006, 0.006), start[1] + (end[1] - start[1]) * f + between(-0.006, 0.006)]);
    }
    route.push(end);
    const km = Math.max(Math.round(routeKm(route) * 100) / 100, 1);
    const stops = chance(0.3) ? route.slice(1, -1).slice(0, int(1, 2)).map((p, i) => ({ seq: i + 1, address: `Stop ${n}-${i + 1}`, lng: Number(p[0].toFixed(6)), lat: Number(p[1].toFixed(6)) })) : [];
    const seats = pickWeighted(rand, [[1, 15], [2, 35], [3, 50]]);
    const rate = driver.vehicleType === 'electric' ? '0.025' : '0.050'; // the starting rates (F56)

    let status;
    if (departure.getTime() > now.getTime()) status = 'available';
    else if (now.getTime() - departure.getTime() < est * MIN) status = 'in_progress';
    else status = pick(['completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'cancelled', 'expired']);

    rides.push({ id: rideId++, driver, departure, est, km, route, stops, seats, rate, status, passengers: new Set([driver.id]), bookings: [] });
  }

  // ---- bookings ----
  let count = 0;
  const addBooking = (ride, status, over = {}) => {
    if (count >= opts.bookings) return null;
    let passenger;
    for (let tries = 0; tries < 20; tries++) { const c = pick(users); if (!ride.passengers.has(c.id)) { passenger = c; break; } }
    if (!passenger) return null;
    ride.passengers.add(passenger.id);
    const f1 = between(0, 0.45), f2 = between(f1 + 0.2, 1);
    const requested = new Date(ride.departure.getTime() - between(1, 48) * HOUR);
    const b = { id: bookingId++, ride, passenger, status, f1, f2, planned: Math.max(Math.round((f2 - f1) * ride.km * 100) / 100, 0.5),
      method: chance(0.7) ? 'wallet' : 'cash', requested, accepted: null, cancelled_by: null, reason: null, cancelled_at: null, arrived_at: null, arrived_point: null,
      km_at_pickup: null, km_at_dropoff: null, completed_at: null, fare: null, payment_status: null, pcash: null, dcash: null, rating_d: null, review_d: null, rating_p: null, review_p: null, ...over };
    if (['accepted', 'on_board', 'no_show', 'completed'].includes(status)) b.accepted = new Date(requested.getTime() + int(1, 120) * MIN);
    ride.bookings.push(b); bookings.push(b); count++;
    return b;
  };
  const cancel = (b, by, reason, after = int(5, 600) * MIN) => { b.status = 'cancelled'; b.cancelled_by = by; b.reason = reason; b.cancelled_at = new Date(b.requested.getTime() + after); };

  for (const ride of rides) {
    const cap = ride.seats;
    if (ride.status === 'completed') {
      const k = pickWeighted(rand, [[0, 3], [1, 22], [2, 37], [3, 38]]);
      for (let i = 0; i < Math.min(k, cap); i++) addBooking(ride, 'completed');
      for (let i = 0; i < pickWeighted(rand, [[0, 72], [1, 23], [2, 5]]); i++) { const b = addBooking(ride, 'cancelled'); if (b) cancel(b, pick(['passenger', 'passenger', 'driver']), 'CHANGED_PLANS'); }
      if (ride.bookings.filter(b => b.status === 'completed').length < cap && chance(0.04)) addBooking(ride, 'no_show');
      if (chance(0.1)) { const b = addBooking(ride, 'rejected'); if (b) b.reason = 'RIDE_FULL'; }
    } else if (ride.status === 'cancelled') {
      for (let i = 0; i < pickWeighted(rand, [[0, 25], [1, 45], [2, 30]]); i++) { const b = addBooking(ride, 'cancelled'); if (b) { b.accepted = new Date(b.requested.getTime() + 30 * MIN); cancel(b, 'driver', 'DRIVER_CANCELLED_RIDE', 6 * HOUR); } }
    } else if (ride.status === 'expired') {
      for (let i = 0; i < pickWeighted(rand, [[0, 30], [1, 40], [2, 30]]); i++) addBooking(ride, 'expired');
    } else if (ride.status === 'in_progress') {
      for (let i = 0; i < Math.min(pickWeighted(rand, [[1, 60], [2, 30], [3, 10]]), cap); i++) addBooking(ride, 'on_board');
    } else { // available or full
      const accepted = Math.min(pickWeighted(rand, [[0, 25], [1, 35], [2, 25], [3, 15]]), cap);
      for (let i = 0; i < accepted; i++) addBooking(ride, 'accepted');
      for (let i = 0; i < pickWeighted(rand, [[0, 15], [1, 30], [2, 30], [3, 25]]); i++) addBooking(ride, 'pending');
      if (chance(0.15)) { const b = addBooking(ride, 'rejected'); if (b) b.reason = 'DRIVER_DECLINED'; }
      if (chance(0.2)) { const b = addBooking(ride, 'cancelled'); if (b) cancel(b, 'passenger', 'CHANGED_PLANS'); }
      if (ride.bookings.filter(b => b.status === 'accepted').length >= cap) ride.status = 'full';
    }
  }
  // top up to the requested number of bookings with what fits each ride's state
  for (let guard = 0; count < opts.bookings && guard < opts.bookings * 30; guard++) {
    const ride = pick(rides);
    if (ride.status === 'completed') { const b = addBooking(ride, 'cancelled'); if (b) cancel(b, 'passenger', 'CHANGED_PLANS'); }
    else if (ride.status === 'available') { if (chance(0.7)) addBooking(ride, 'pending'); else { const b = addBooking(ride, 'cancelled'); if (b) cancel(b, 'passenger', 'CHANGED_PLANS'); } }
    else if (ride.status === 'full') { const b = addBooking(ride, 'rejected'); if (b) b.reason = 'RIDE_FULL'; }
    else if (ride.status === 'expired') addBooking(ride, 'expired');
    else if (ride.status === 'cancelled') { const b = addBooking(ride, 'cancelled'); if (b) { b.accepted = new Date(b.requested.getTime() + 30 * MIN); cancel(b, 'driver', 'DRIVER_CANCELLED_RIDE', 6 * HOUR); } }
  }

  // ---- settle each ride: times, fares, payments, the ledger, seats ----
  for (const ride of rides) {
    const live = ['accepted', 'on_board', 'completed', 'no_show'];
    ride.seats_available = ride.seats - ride.bookings.filter(b => live.includes(b.status)).length;
    if (ride.status === 'completed') {
      ride.started = new Date(ride.departure.getTime() + int(0, 10) * MIN);
      ride.ended = new Date(ride.started.getTime() + ride.est * MIN);
    } else if (ride.status === 'in_progress') ride.started = new Date(ride.departure.getTime() + 2 * MIN);
    else if (ride.status === 'cancelled') ride.cancelled_at = new Date(ride.departure.getTime() - int(1, 30) * HOUR);
    if (ride.status === 'cancelled') for (const b of ride.bookings) { b.cancelled_at = new Date(Math.min(b.cancelled_at.getTime(), ride.cancelled_at.getTime())); if (b.cancelled_at < b.requested) b.cancelled_at = new Date(b.requested.getTime() + MIN); }

    const riders = ride.bookings.filter(b => b.status === 'completed');
    if (riders.length) {
      for (const b of riders) {
        b.km_at_pickup = Math.round(b.f1 * ride.km * 100) / 100;
        b.km_at_dropoff = chance(0.03) ? null : Math.round(b.f2 * ride.km * 100) / 100; // a GPS gap: charged by planned_km (O5)
        b.completed_at = ride.ended;
      }
      const fares = computeFares({ ratePerKm: ride.rate, seatsTotal: ride.seats, riders: riders.map(b => ({ bookingId: b.id, kmAtPickup: b.km_at_pickup, kmAtDropoff: b.km_at_dropoff, plannedKm: b.planned })) });
      for (const b of riders) {
        b.fare = fares.find(f => f.bookingId === b.id).fareCents;
        const o = rand();
        if (b.method === 'wallet') b.payment_status = 'paid';
        else b.payment_status = o < 0.88 ? 'paid' : o < 0.94 ? 'unpaid' : o < 0.97 ? 'disputed' : 'defaulted';
        const at = ride.ended;
        if (b.payment_status === 'paid' && b.method === 'wallet') {
          if (b.fare > 0) { tx({ user_id: b.passenger.id, ride_id: ride.id, booking_id: b.id, type: 'fare', cents: -b.fare, created_at: at }); tx({ user_id: ride.driver.id, ride_id: ride.id, booking_id: b.id, type: 'fare', cents: b.fare, created_at: at }); }
        } else if (b.payment_status === 'paid') { b.pcash = new Date(at.getTime() + int(1, 60) * MIN); b.dcash = new Date(at.getTime() + int(1, 60) * MIN); }
        else if (b.payment_status === 'unpaid' || b.payment_status === 'disputed') {
          b.passenger.held += D; // the deposit stays held (D11)
          if (b.payment_status === 'disputed') b.pcash = new Date(at.getTime() + int(1, 60) * MIN);
        } else { // defaulted: the deposit goes to the driver, the passenger is charged the fare minus the deposit
          const t2 = new Date(at.getTime() + 24 * HOUR);
          tx({ user_id: b.passenger.id, ride_id: ride.id, booking_id: b.id, type: 'deposit_forfeit', cents: -D, created_at: t2 });
          tx({ user_id: ride.driver.id, ride_id: ride.id, booking_id: b.id, type: 'deposit_forfeit', cents: D, created_at: t2 });
          if (b.fare > D) tx({ user_id: b.passenger.id, ride_id: ride.id, booking_id: b.id, type: 'fare', cents: -(b.fare - D), created_at: t2 });
        }
        if (b.payment_status === 'paid') {
          if (chance(0.6)) { b.rating_d = int(3, 5); b.review_d = chance(0.3) ? 'Good ride' : null; }
          if (chance(0.4)) { b.rating_p = int(3, 5); }
        }
      }
      // the commission, capped at 20% of the ride's fares as completeRide does (F56); nothing when that is under a cent
      const commission = Math.min(COMMISSION, Math.floor((fares.reduce((sum, f) => sum + f.fareCents, 0) * RIDE_FEE_CAP_PERCENT) / 100));
      if (commission > 0) tx({ user_id: ride.driver.id, ride_id: ride.id, type: 'commission', cents: -commission, created_at: ride.ended });
    }
    for (const b of ride.bookings) {
      if (b.status === 'on_board') { b.km_at_pickup = Math.round(b.f1 * ride.km * 100) / 100; b.arrived_at = new Date(ride.departure.getTime() - 3 * MIN); b.arrived_point = pointAt(ride.route, b.f1); }
      if (b.status === 'no_show') { // a no-show forfeits the deposit
        b.arrived_at = new Date(ride.departure.getTime() - 5 * MIN); b.arrived_point = pointAt(ride.route, b.f1);
        const t3 = new Date(b.arrived_at.getTime() + 10 * MIN);
        tx({ user_id: b.passenger.id, ride_id: ride.id, booking_id: b.id, type: 'deposit_forfeit', cents: -D, created_at: t3 });
        tx({ user_id: ride.driver.id, ride_id: ride.id, booking_id: b.id, type: 'deposit_forfeit', cents: D, created_at: t3 });
      }
      if (['pending', 'accepted', 'on_board'].includes(b.status)) b.passenger.held += D;
    }
  }
  return { users, profiles, documents, rides, bookings, ledger };
}

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
function pickWeighted(rand, pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) { if ((r -= w) < 0) return v; }
  return pairs[pairs.length - 1][0];
}

// ---- write it ----
async function loadVolume(conn, options = {}, now = new Date()) {
  const opts = { ...DEFAULTS, ...options };
  now = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const [[exists]] = await conn.query("SELECT COUNT(*) AS n FROM `user` WHERE phone LIKE '+96277%'");
  if (exists.n > 0) throw new Error('Volume data is already loaded. Rebuild first: npm run db:reset -- ecoride_test --seed');
  const [[admins]] = await conn.query('SELECT COUNT(*) AS n FROM `admin` WHERE id IN (?, ?)', [FINANCE, VERIFIER]);
  if (admins.n !== 2) throw new Error('The seed is missing (admins 3 and 4). Run: npm run db:reset -- ecoride_test --seed');
  const [[ids]] = await conn.query('SELECT (SELECT COALESCE(MAX(id), 0) FROM `user`) AS u, (SELECT COALESCE(MAX(id), 0) FROM ride) AS r, (SELECT COALESCE(MAX(id), 0) FROM booking) AS b, (SELECT COALESCE(MAX(id), 0) FROM wallet_transaction) AS t');
  const [[hash]] = await conn.query('SELECT password_hash FROM `user` WHERE id = 1');
  const data = generate(opts, { userId: ids.u + 1, rideId: ids.r + 1, bookingId: ids.b + 1, txId: ids.t + 1, passwordHash: hash.password_hash, now });

  await conn.query("SET time_zone = '+00:00'");
  await conn.beginTransaction();
  try {
    await insertRows(conn, 'user', ['id', 'full_name', 'phone', 'password_hash', 'photo_path', 'status', 'last_mode', 'wallet_balance', 'held_balance', 'failed_logins', 'token_version', 'device_token', 'created_at'],
      data.users.map(u => ({ ...u, wallet_balance: fromCents(u.wallet), held_balance: fromCents(u.held) })));
    await insertRows(conn, 'driver_profile', ['user_id', 'driver_status', 'plate_number', 'vehicle_model', 'vehicle_color', 'vehicle_type', 'seat_capacity', 'reverification_date', 'pending_vehicle'], data.profiles);
    await insertRows(conn, 'driver_document', ['driver_id', 'type', 'file_path', 'expiry_date', 'status', 'reviewed_by', 'reject_reason', 'submitted_at'], data.documents);
    await insertRows(conn, 'ride', ['id', 'driver_id', 'start_address', 'start_point', 'end_address', 'end_point', 'route', 'stops', 'departure_at', 'est_duration_min', 'rate_per_km', 'vehicle_type', 'seats_total', 'seats_available',
      'actual_km', 'status', 'started_at', 'ended_at', 'ended_by', 'cancelled_by', 'cancel_reason', 'cancelled_at'],
      data.rides.map(r => ({
        id: r.id, driver_id: r.driver.id, start_address: `Start ${r.id}`, start_point: geo(r.route[0]), end_address: `End ${r.id}`, end_point: geo(r.route[r.route.length - 1]), route: line(r.route),
        stops: r.stops.length ? JSON.stringify(r.stops) : null, departure_at: r.departure, est_duration_min: r.est, rate_per_km: r.rate, vehicle_type: r.driver.vehicleType, seats_total: r.seats,
        seats_available: r.seats_available, actual_km: r.status === 'completed' ? r.km.toFixed(2) : null, status: r.status, started_at: r.started || null, ended_at: r.ended || null,
        ended_by: r.status === 'completed' ? 'driver' : null, cancelled_by: r.status === 'cancelled' ? 'driver' : null, cancel_reason: r.status === 'cancelled' ? 'Vehicle problem' : null, cancelled_at: r.cancelled_at || null })));
    await insertRows(conn, 'booking', ['id', 'ride_id', 'passenger_id', 'pickup_address', 'pickup_point', 'dropoff_address', 'dropoff_point', 'planned_km', 'payment_method', 'status', 'cancelled_by', 'reason_code', 'requested_at',
      'accepted_at', 'cancelled_at', 'arrived_at', 'arrived_point', 'km_at_pickup', 'km_at_dropoff', 'completed_at', 'fare', 'payment_status', 'passenger_cash_confirmed_at', 'driver_cash_confirmed_at',
      'rating_for_driver', 'review_for_driver', 'rating_for_passenger', 'review_for_passenger'],
      data.bookings.map(b => ({
        id: b.id, ride_id: b.ride.id, passenger_id: b.passenger.id, pickup_address: `Pickup ${b.id}`, pickup_point: geo(pointAt(b.ride.route, b.f1)), dropoff_address: `Dropoff ${b.id}`, dropoff_point: geo(pointAt(b.ride.route, b.f2)),
        planned_km: b.planned.toFixed(2), payment_method: b.method, status: b.status, cancelled_by: b.cancelled_by, reason_code: b.reason, requested_at: b.requested, accepted_at: b.accepted, cancelled_at: b.cancelled_at,
        arrived_at: b.arrived_at, arrived_point: b.arrived_point ? geo(b.arrived_point) : null, km_at_pickup: b.km_at_pickup === null ? null : b.km_at_pickup.toFixed(2),
        km_at_dropoff: b.km_at_dropoff === null ? null : b.km_at_dropoff.toFixed(2), completed_at: b.completed_at, fare: b.fare === null ? null : fromCents(b.fare), payment_status: b.payment_status,
        passenger_cash_confirmed_at: b.pcash, driver_cash_confirmed_at: b.dcash, rating_for_driver: b.rating_d, review_for_driver: b.review_d, rating_for_passenger: b.rating_p, review_for_passenger: null })));
    await insertRows(conn, 'wallet_transaction', ['id', 'user_id', 'ride_id', 'booking_id', 'type', 'amount', 'status', 'cliq_reference', 'cliq_transfer_at', 'proof_path', 'payout_name', 'payout_alias', 'reverses_id', 'processed_by', 'note', 'created_at'],
      data.ledger.map(t => ({ ...t, amount: fromCents(t.cents) })));
    await conn.commit();
  } catch (err) { await conn.rollback(); throw err; }

  const byStatus = rows => rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
  return {
    users: data.users.length, drivers: data.profiles.length, documents: data.documents.length, rides: data.rides.length, bookings: data.bookings.length, ledgerRows: data.ledger.length,
    ridesByStatus: byStatus(data.rides), bookingsByStatus: byStatus(data.bookings),
  };
}

function parseArgs(argv) {
  const out = { db: null, options: {}, checks: true };
  for (const a of argv) {
    const m = a.match(/^--(users|drivers|rides|bookings|seed)=(\d+)$/);
    if (m) out.options[m[1]] = Number(m[2]);
    else if (a === '--no-checks') out.checks = false;
    else if (!a.startsWith('--') && !out.db) out.db = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!out.db) throw new Error('Usage: load-volume.js ecoride_test [--users=N --drivers=N --rides=N --bookings=N --seed=N --no-checks]');
  assertTestDatabase(out.db);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const conn = await mysql.createConnection({ ...appConfig(), database: args.db, timezone: 'Z' });
  try {
    const t0 = Date.now();
    const summary = await loadVolume(conn, args.options);
    console.log(`Loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s:`, JSON.stringify(summary, null, 2));
  } finally { await conn.end(); }
  if (args.checks) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'run-checks.js'), args.db], { encoding: 'utf8' });
    process.stdout.write(r.stdout);
    if (r.status !== 0) { process.stderr.write(r.stderr); process.exit(1); }
  }
}

if (require.main === module) main().catch(err => { console.error('load-volume failed:', err.message); process.exit(1); });

module.exports = { loadVolume, generate, assertTestDatabase, parseArgs, DEFAULTS };
