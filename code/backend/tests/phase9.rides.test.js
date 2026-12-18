// Phase 9: ride creation and editing, the overlap check, spatial search against the seed data, and rating summaries.
const fs = require('fs');
const turf = require('@turf/turf');
const path = require('path');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const rideRepo = require('../src/db/rideRepo');
const searchRepo = require('../src/db/searchRepo');
const ratingRepo = require('../src/db/ratingRepo');
const settingRepo = require('../src/db/settingRepo');
const driverRepo = require('../src/db/driverRepo');
const { searchRides, nearbyMatches } = require('../src/services/search');
const { matchRoute } = require('../src/services/matching');
const { parseChecks } = require('../scripts/run-checks');

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); });
const checks = parseChecks(fs.readFileSync(path.resolve(__dirname, '..', '..', 'DataBase', 'checks.sql'), 'utf8'));

async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}
async function checksClean(c) {
  for (const ch of checks) expect({ check: ch.name, rows: (await c.query(ch.sql))[0] }).toEqual({ check: ch.name, rows: [] });
}

const LAYLA = 1, OMAR = 2, SARA = 3, NOUR = 5;
const min = m => m * 60 * 1000;
const ABDALI = [35.9066, 31.9640], UJ = [35.8730, 32.0140]; // the seeded available ride R4 runs Abdali -> Shmeisani -> Jubeiha -> University of Jordan
const ROUTE_R4 = [[35.9066, 31.9640], [35.8950, 31.9900], [35.8880, 32.0190], [35.8730, 32.0140]];
const place = (address, coord) => ({ address, coord });
const newRide = (c, over = {}) => rideRepo.create(c, {
  driverId: LAYLA, start: place('Abdali', ABDALI), end: place('University of Jordan', UJ), routeCoords: ROUTE_R4,
  stops: [], departureAt: new Date(Date.now() + 5 * 24 * 3600 * 1000), estDurationMin: 40, seats: 3, ...over });

describe('rideRepo.create', () => {
  test('copies the current setting rate and the profile vehicle type, with seats_available = seats_total', () => t(async c => {
    await settingRepo.update(c, 'rate_per_km_electric', '0.060');
    const layla = await rideRepo.findById(c, await newRide(c));
    expect(layla).toMatchObject({ driver_id: LAYLA, vehicle_type: 'electric', rate_per_km: '0.060', seats_total: 3, seats_available: 3, status: 'available', est_duration_min: 40, actual_km: null });
    // Omar is hybrid, and has a vehicle change pending in the seed, so approve it first to let him create rides
    await driverRepo.rejectVehicleChange(c, OMAR);
    const omar = await rideRepo.findById(c, await newRide(c, { driverId: OMAR, seats: 2 }));
    expect(omar).toMatchObject({ vehicle_type: 'hybrid', rate_per_km: '0.050', seats_total: 2, seats_available: 2 });
    await checksClean(c);
  }));

  test('older rides keep their own copy when the setting changes later', () => t(async c => {
    const before = await newRide(c);
    await settingRepo.update(c, 'rate_per_km_electric', '0.099');
    const after = await newRide(c);
    expect((await rideRepo.findById(c, before)).rate_per_km).toBe('0.025');
    expect((await rideRepo.findById(c, after)).rate_per_km).toBe('0.099');
  }));

  test('points and route are stored and read back in [lng, lat] order, with numbered stops', () => t(async c => {
    const id = await newRide(c, { stops: [{ address: 'Shmeisani', coord: [35.8950, 31.9900] }, { address: 'Jubeiha', lng: 35.8880, lat: 32.0190 }] });
    const ride = await rideRepo.findById(c, id);
    expect(ride.start).toEqual([35.9066, 31.964]);
    expect(ride.end).toEqual([35.873, 32.014]);
    expect(ride.routeCoords).toEqual(ROUTE_R4);
    expect(ride.stops).toEqual([{ seq: 1, address: 'Shmeisani', lng: 35.895, lat: 31.99 }, { seq: 2, address: 'Jubeiha', lng: 35.888, lat: 32.019 }]);
    expect(ride).not.toHaveProperty('route');
    expect((await rideRepo.findById(c, await newRide(c))).stops).toBeNull(); // no stops is NULL
  }));

  test('returns null for a driver who is not approved or has a vehicle change waiting (UC-15 1b)', () => t(async c => {
    expect(await newRide(c, { driverId: OMAR })).toBeNull(); // seeded pending_vehicle
    expect(await newRide(c, { driverId: NOUR })).toBeNull(); // pending application
    expect(await newRide(c, { driverId: 6 })).toBeNull(); // suspended
    expect(await newRide(c, { driverId: 10 })).toBeNull(); // rejected
    expect(await newRide(c, { driverId: SARA })).toBeNull(); // not a driver
    expect(await newRide(c, { driverId: 999999 })).toBeNull();
    await driverRepo.rejectVehicleChange(c, OMAR);
    expect(await newRide(c, { driverId: OMAR })).toEqual(expect.any(Number)); // the block is lifted
  }));

  test('bad input is refused: seats, duration, stops and places', () => t(async c => {
    await expect(newRide(c, { seats: 0 })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_ride_seats_total' });
    await expect(newRide(c, { estDurationMin: 0 })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_ride_positive' });
    await expect(newRide(c, { stops: [{ address: 'x' }] })).rejects.toThrow(TypeError);
    await expect(newRide(c, { start: { coord: ABDALI } })).rejects.toThrow(TypeError);
    await expect(newRide(c, { departureAt: '2030-01-01' })).rejects.toThrow(TypeError);
    await expect(newRide(c, { routeCoords: [ABDALI] })).rejects.toThrow(TypeError);
    await expect(newRide(c, { start: place('x', [200, 0]) })).rejects.toThrow(RangeError);
  }));
});

describe('FR01: a ride may not depart after the driver\'s re-verification date', () => {
  const { RideError } = rideRepo;
  const DATE = '2031-03-15'; // the re-verification date used below (a date in Jordan)
  const withDate = async c => { await driverRepo.setReverificationDate(c, LAYLA, DATE); };
  const at = iso => new Date(iso);

  test('the seeded drivers re-verify on 2033-12-31, so rides in 2031 and 2032 are allowed', () => t(async c => {
    expect((await driverRepo.findByUserId(c, LAYLA)).reverification_date).toEqual(new Date('2033-12-31T00:00:00Z'));
    expect(await newRide(c, { departureAt: at('2032-06-01T10:00:00Z') })).toEqual(expect.any(Number));
  }));

  test('a ride departing exactly on the date is allowed, at any time of that day in Jordan', () => t(async c => {
    await withDate(c);
    expect(await newRide(c, { departureAt: at('2031-03-15T10:00:00Z') })).toEqual(expect.any(Number));
    expect(await newRide(c, { departureAt: at('2031-03-14T21:00:00Z') })).toEqual(expect.any(Number)); // 00:00 on the 15th in Jordan
    expect(await newRide(c, { departureAt: at('2031-03-15T20:59:59Z') })).toEqual(expect.any(Number)); // 23:59:59 on the 15th in Jordan
  }));

  test('a ride departing one day after the date is rejected with RIDE_AFTER_REVERIFICATION, and nothing is created', () => t(async c => {
    await withDate(c);
    const before = (await c.query('SELECT COUNT(*) AS n FROM ride'))[0][0].n;
    const err = await newRide(c, { departureAt: at('2031-03-16T10:00:00Z') }).catch(e => e);
    expect(err).toBeInstanceOf(RideError);
    expect(err).toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION', details: { reverificationDate: DATE, departureDate: '2031-03-16' } });
    expect(err.message).toMatch(/2031-03-16.*2031-03-15/);
    expect((await c.query('SELECT COUNT(*) AS n FROM ride'))[0][0].n).toBe(before);
    await expect(newRide(c, { departureAt: at('2032-01-01T10:00:00Z') })).rejects.toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION' });
  }));

  test('the date is a date in Jordan, not in UTC: 21:00 UTC on the date is already the next day there', () => t(async c => {
    await withDate(c);
    await expect(newRide(c, { departureAt: at('2031-03-15T21:00:00Z') })).rejects.toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION', details: { departureDate: '2031-03-16' } });
    expect(rideRepo.localDate(at('2031-03-15T20:59:59Z'))).toBe('2031-03-15');
    expect(rideRepo.localDate(at('2031-03-15T21:00:00Z'))).toBe('2031-03-16');
  }));

  test('a driver with a vehicle change waiting, or who is not approved, still gets null (the other block), not the date error', () => t(async c => {
    await driverRepo.setReverificationDate(c, OMAR, DATE);
    expect(await newRide(c, { driverId: OMAR, departureAt: at('2031-05-01T10:00:00Z') })).toBeNull(); // seeded pending_vehicle
    expect(await newRide(c, { driverId: NOUR, departureAt: at('2040-01-01T10:00:00Z') })).toBeNull(); // pending application
    await driverRepo.rejectVehicleChange(c, OMAR);
    await expect(newRide(c, { driverId: OMAR, departureAt: at('2031-05-01T10:00:00Z') })).rejects.toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION' });
    expect(await newRide(c, { driverId: OMAR, departureAt: at('2031-03-01T10:00:00Z') })).toEqual(expect.any(Number));
  }));

  test('editing: moving the departure past the date is rejected, the ride is unchanged', () => t(async c => {
    const id = await newRide(c, { departureAt: at('2031-03-10T10:00:00Z') });
    await withDate(c);
    const err = await rideRepo.updateBeforeAcceptance(c, id, { departureAt: at('2031-03-16T08:00:00Z') }).catch(e => e);
    expect(err).toBeInstanceOf(RideError);
    expect(err).toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION', details: { reverificationDate: DATE, departureDate: '2031-03-16' } });
    expect((await rideRepo.findById(c, id)).departure_at).toEqual(at('2031-03-10T10:00:00Z'));
    // the same edit with other fields in it is refused as a whole
    await expect(rideRepo.updateBeforeAcceptance(c, id, { departureAt: at('2031-03-16T08:00:00Z'), estDurationMin: 99 })).rejects.toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION' });
    expect((await rideRepo.findById(c, id)).est_duration_min).toBe(40);
  }));

  test('editing: moving the departure onto the date, or earlier, is allowed', () => t(async c => {
    const id = await newRide(c, { departureAt: at('2031-03-10T10:00:00Z') });
    await withDate(c);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { departureAt: at('2031-03-15T20:59:59Z') })).toBe(1);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { departureAt: at('2031-03-01T08:00:00Z') })).toBe(1);
    await expect(rideRepo.updateBeforeAcceptance(c, id, { departureAt: at('2031-03-15T21:00:00Z') })).rejects.toMatchObject({ code: 'RIDE_AFTER_REVERIFICATION' });
  }));

  test('editing other fields never triggers the check, even if the ride already departs after the date', () => t(async c => {
    const id = await newRide(c, { departureAt: at('2031-04-20T10:00:00Z') });
    await withDate(c); // the date moved to before this ride (for example a licence was renewed with an earlier expiry)
    expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 55, end: place('Elsewhere', [35.88, 32.0]) })).toBe(1);
    expect((await rideRepo.findById(c, id)).est_duration_min).toBe(55);
  }));

  test('when the ride cannot be edited anyway, the answer is 0 (not the date error)', () => t(async c => {
    await withDate(c);
    // seeded ride 4 has an accepted booking, ride 1 is completed: both are 0 whatever the date
    expect(await rideRepo.updateBeforeAcceptance(c, 4, { departureAt: at('2031-04-01T10:00:00Z') })).toBe(0);
    expect(await rideRepo.updateBeforeAcceptance(c, 1, { departureAt: at('2031-04-01T10:00:00Z') })).toBe(0);
    expect(await rideRepo.updateBeforeAcceptance(c, 999999, { departureAt: at('2031-04-01T10:00:00Z') })).toBe(0);
    await expect(rideRepo.updateBeforeAcceptance(c, 4, { departureAt: '2031-04-01' })).rejects.toThrow(TypeError);
  }));
});

describe('counting, reading and listing', () => {
  test('countActiveByDriver counts available, full and in-progress rides only', () => t(async c => {
    expect(await rideRepo.countActiveByDriver(c, LAYLA)).toBe(2); // R3 in progress, R4 available (R1 completed, R7 expired do not count)
    expect(await rideRepo.countActiveByDriver(c, OMAR)).toBe(1); // R5 full (R2/R8/R9/R10 completed, R6 cancelled)
    expect(await rideRepo.countActiveByDriver(c, SARA)).toBe(0);
    await newRide(c);
    expect(await rideRepo.countActiveByDriver(c, LAYLA)).toBe(3);
  }));

  test('findById returns null for an unknown ride, and the seeded R1 route starts in Zarqa', () => t(async c => {
    expect(await rideRepo.findById(c, 999999)).toBeNull();
    const r1 = await rideRepo.findById(c, 1);
    expect(r1.start).toEqual([36.088, 32.0728]);
    expect(r1.routeCoords.length).toBeGreaterThan(100); // a real road route (scripts/rebuild-seed-routes.js), not a few straight segments
    expect(r1.routeCoords[0]).toEqual([36.088, 32.0728]);
    expect(r1.stops).toEqual([{ seq: 1, address: 'Rusaifa Roundabout', lng: 36.046, lat: 32.016 }]);
  }));

  test('listByDriver: newest departure first, optional status filter, no geometry', () => t(async c => {
    const all = await rideRepo.listByDriver(c, LAYLA);
    expect(all.map(r => r.id)).toEqual([4, 3, 7, 1]); // R4 (tomorrow), R3 (now), R7 (5 Nov), R1 (12 Oct)
    expect(all[0]).not.toHaveProperty('route');
    expect((await rideRepo.listByDriver(c, LAYLA, { statuses: ['available', 'in_progress'] })).map(r => r.id)).toEqual([4, 3]);
    expect((await rideRepo.listByDriver(c, LAYLA, { limit: 1, offset: 1 })).map(r => r.id)).toEqual([3]);
    expect(await rideRepo.listByDriver(c, SARA)).toEqual([]);
  }));
});

describe('updateBeforeAcceptance', () => {
  test('changes the places, route, stops, time and duration of an editable ride', () => t(async c => {
    const id = await newRide(c);
    const when = new Date(Math.floor((Date.now() + 6 * 24 * 3600 * 1000) / 1000) * 1000); // DATETIME keeps whole seconds
    const n = await rideRepo.updateBeforeAcceptance(c, id, {
      start: place('New start', [35.91, 31.97]), end: place('New end', [35.88, 32.01]), routeCoords: [[35.91, 31.97], [35.89, 31.99], [35.88, 32.01]],
      stops: [{ address: 'Middle', coord: [35.89, 31.99] }], departureAt: when, estDurationMin: 55 });
    expect(n).toBe(1);
    const ride = await rideRepo.findById(c, id);
    expect(ride).toMatchObject({ start_address: 'New start', end_address: 'New end', est_duration_min: 55 });
    expect(ride.start[0]).toBeCloseTo(35.91, 9);
    expect(ride.start[1]).toBeCloseTo(31.97, 9);
    expect(ride.routeCoords).toHaveLength(3);
    expect(ride.stops).toEqual([{ seq: 1, address: 'Middle', lng: 35.89, lat: 31.99 }]);
    expect(ride.departure_at.getTime()).toBe(when.getTime());
    expect(await rideRepo.updateBeforeAcceptance(c, id, { stops: [] })).toBe(1);
    expect((await rideRepo.findById(c, id)).stops).toBeNull();
  }));

  test('a pending request does not block editing, an accepted booking does', () => t(async c => {
    const id = await newRide(c);
    const [b] = await c.query(`INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, accepted_at)
      VALUES (?, ?, 'p', ST_GeomFromText('POINT(35.91 31.96)', 4326, 'axis-order=long-lat'), 'd', ST_GeomFromText('POINT(35.88 32.01)', 4326, 'axis-order=long-lat'), 5, 'cash', 'pending', NULL)`, [id, SARA]);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 50 })).toBe(1);
    await c.query("UPDATE booking SET status = 'accepted', accepted_at = UTC_TIMESTAMP() WHERE id = ?", [b.insertId]);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 60 })).toBe(0);
    expect((await rideRepo.findById(c, id)).est_duration_min).toBe(50);
    await c.query("UPDATE booking SET status = 'on_board' WHERE id = ?", [b.insertId]);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 60 })).toBe(0);
  }));

  test('seeded rides: R4 has an accepted booking (0 rows), R5 is full with accepted bookings (0), R3 is in progress (0), R1 is completed (0)', () => t(async c => {
    for (const id of [4, 5, 3, 1, 6, 7]) expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 99 })).toBe(0);
    expect((await rideRepo.findById(c, 4)).est_duration_min).toBe(18);
  }));

  test('a cancelled and an unknown ride affect 0 rows, an empty change affects 0, bad values are refused', () => t(async c => {
    const id = await newRide(c);
    expect(await rideRepo.updateBeforeAcceptance(c, id, {})).toBe(0);
    expect(await rideRepo.updateBeforeAcceptance(c, 999999, { estDurationMin: 10 })).toBe(0);
    await expect(rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 0 })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await c.query("UPDATE ride SET status = 'cancelled', cancelled_by = 'driver', cancelled_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
    expect(await rideRepo.updateBeforeAcceptance(c, id, { estDurationMin: 10 })).toBe(0);
  }));
});

describe('increaseSeats', () => {
  test('turns a full ride available again: the seeded full ride R5 goes from 2 to 3 seats', () => t(async c => {
    expect(await rideRepo.increaseSeats(c, 5, 3)).toBe(1);
    expect(await rideRepo.findById(c, 5)).toMatchObject({ seats_total: 3, seats_available: 1, status: 'available' });
    await checksClean(c); // seats_match and ride_status_matches_seats still hold
  }));

  test('adds the difference to seats_available on an available ride', () => t(async c => {
    expect(await rideRepo.increaseSeats(c, 4, 4)).toBe(1); // R4: 3 total, 2 available, 1 accepted
    expect(await rideRepo.findById(c, 4)).toMatchObject({ seats_total: 4, seats_available: 3, status: 'available' });
    await checksClean(c);
  }));

  test('affects 0 rows unless the new total is higher, and never touches a ride in progress or finished', () => t(async c => {
    expect(await rideRepo.increaseSeats(c, 5, 2)).toBe(0); // same
    expect(await rideRepo.increaseSeats(c, 5, 1)).toBe(0); // lower
    expect(await rideRepo.increaseSeats(c, 3, 4)).toBe(0); // in progress
    expect(await rideRepo.increaseSeats(c, 1, 4)).toBe(0); // completed
    expect(await rideRepo.increaseSeats(c, 6, 4)).toBe(0); // cancelled
    expect(await rideRepo.increaseSeats(c, 999999, 4)).toBe(0);
    expect(await rideRepo.findById(c, 5)).toMatchObject({ seats_total: 2, seats_available: 0, status: 'full' });
    await expect(rideRepo.increaseSeats(c, 5, 0)).rejects.toThrow(RangeError);
    await expect(rideRepo.increaseSeats(c, 5, 2.5)).rejects.toThrow(RangeError);
  }));
});

describe('userHasOverlap', () => {
  const busy = async (c, rideId) => rideRepo.windowFor((await rideRepo.findById(c, rideId)).departure_at, (await rideRepo.findById(c, rideId)).est_duration_min);

  test('windowFor is departure to departure + duration + 30 minutes', () => {
    const w = rideRepo.windowFor(new Date('2030-01-01T08:00:00Z'), 40);
    expect(w.from.toISOString()).toBe('2030-01-01T08:00:00.000Z');
    expect(w.to.toISOString()).toBe('2030-01-01T09:10:00.000Z');
  });

  test('a passenger with a live booking overlaps its window, not the time before or after it', () => t(async c => {
    const w = await busy(c, 5); // Sara has an accepted booking on R5 (departs in 2 days, 35 min)
    expect(await rideRepo.userHasOverlap(c, SARA, w.from, w.to)).toBe(true);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.from.getTime() + min(10)), new Date(w.from.getTime() + min(20)))).toBe(true); // inside
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.from.getTime() - min(30)), new Date(w.from.getTime() + min(1)))).toBe(true); // starts before, ends inside
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.from.getTime() - min(120)), new Date(w.from.getTime() - min(5)))).toBe(false);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.to.getTime() + min(5)), new Date(w.to.getTime() + min(60)))).toBe(false);
  }));

  test('touching ends do not overlap: ending exactly when the other starts, and starting exactly when it ends', () => t(async c => {
    const w = await busy(c, 5);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.from.getTime() - min(60)), w.from)).toBe(false);
    expect(await rideRepo.userHasOverlap(c, SARA, w.to, new Date(w.to.getTime() + min(60)))).toBe(false);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.from.getTime() - min(60)), new Date(w.from.getTime() + 1000))).toBe(true);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w.to.getTime() - 1000), new Date(w.to.getTime() + min(60)))).toBe(true);
  }));

  test('a driver overlaps their own live rides (available, full, in progress)', () => t(async c => {
    const w4 = await busy(c, 4); // Layla's available ride, tomorrow
    expect(await rideRepo.userHasOverlap(c, LAYLA, w4.from, w4.to)).toBe(true);
    const w3 = await busy(c, 3); // her ride in progress
    expect(await rideRepo.userHasOverlap(c, LAYLA, new Date(w3.from.getTime() + min(5)), new Date(w3.from.getTime() + min(10)))).toBe(true);
    const w5 = await busy(c, 5); // Omar's full ride
    expect(await rideRepo.userHasOverlap(c, OMAR, w5.from, w5.to)).toBe(true);
  }));

  test('excludeRideId and excludeBookingId skip the item being edited', () => t(async c => {
    const w4 = await busy(c, 4);
    expect(await rideRepo.userHasOverlap(c, LAYLA, w4.from, w4.to, { excludeRideId: 4 })).toBe(false);
    const w5 = await busy(c, 5);
    expect(await rideRepo.userHasOverlap(c, SARA, w5.from, w5.to, { excludeBookingId: 7 })).toBe(false); // Sara's accepted booking on R5 is booking 7
    expect(await rideRepo.userHasOverlap(c, SARA, w5.from, w5.to, { excludeBookingId: 999 })).toBe(true);
  }));

  test('pending, rejected, cancelled, completed and expired items never overlap', () => t(async c => {
    const w4 = await busy(c, 4);
    expect(await rideRepo.userHasOverlap(c, NOUR, w4.from, w4.to)).toBe(false); // Nour only has a pending booking on R4
    // historic rides: completed R1 (Layla, Sara), cancelled R6 (Omar), expired R7 (Layla)
    const hist = (iso, mins) => rideRepo.windowFor(new Date(iso), mins);
    let w = hist('2026-10-12T07:30:00Z', 45);
    expect(await rideRepo.userHasOverlap(c, LAYLA, w.from, w.to)).toBe(false);
    expect(await rideRepo.userHasOverlap(c, SARA, w.from, w.to)).toBe(false);
    w = hist('2026-11-10T08:00:00Z', 25);
    expect(await rideRepo.userHasOverlap(c, OMAR, w.from, w.to)).toBe(false);
    expect(await rideRepo.userHasOverlap(c, SARA, w.from, w.to)).toBe(false); // her booking there was cancelled
    w = hist('2026-11-05T08:00:00Z', 20);
    expect(await rideRepo.userHasOverlap(c, LAYLA, w.from, w.to)).toBe(false);
  }));

  test('an on-board booking (R3, in progress) counts for the passenger', () => t(async c => {
    const w3 = await busy(c, 3);
    expect(await rideRepo.userHasOverlap(c, SARA, new Date(w3.from.getTime() + min(5)), new Date(w3.from.getTime() + min(10)))).toBe(true);
  }));
});

describe('the wider search when nothing matches exactly (F55)', () => {
  const now = () => new Date();
  const params = (over = {}) => ({ pickup: ABDALI, dropoff: UJ, dayStartUtc: now(), dayEndUtc: new Date(Date.now() + 3 * 24 * 3600 * 1000), now: now(), ...over });
  const east = ([lng, lat], m) => [lng + m / (111320 * Math.cos((lat * Math.PI) / 180)), lat]; // the seeded route heads north, so east is almost perpendicular to it

  test('an exact match leaves the wider list empty', () => t(async c => {
    const res = await searchRides(c, params());
    expect(res.rides.map(r => r.id)).toEqual([4]);
    expect(res.nearby).toEqual([]);
  }));

  test('a route near the pickup only is offered first, with where to meet and leave it', () => t(async c => {
    const res = await searchRides(c, params({ dropoff: east(UJ, 3000) }));
    expect(res.rides).toEqual([]);
    expect(res.nearby.map(r => [r.id, r.tier])).toEqual([[4, 'pickup']]);
    const m = res.nearby[0].match;
    expect(m.dropoffDistanceM).toBeGreaterThan(1000);
    expect(m.pickupOnRoute).toHaveLength(2);
    // a request made at the meeting points passes the booking's route check (the same matchRoute, the same radius)
    const r4 = (await rideRepo.findById(c, 4)).routeCoords;
    const atMeeting = matchRoute(r4, m.pickupOnRoute, m.dropoffOnRoute, 1000);
    expect(atMeeting.matched).toBe(true);
    expect(atMeeting.segmentKm).toBeCloseTo(m.segmentKm, 2);
    expect(res.nearby[0].fare.min).toBeLessThanOrEqual(res.nearby[0].fare.max);
    expect(res.nearby[0]).not.toHaveProperty('route_wkt');
  }));

  test('a route near the dropoff only, then a route near neither: the tiers', () => t(async c => {
    expect((await searchRides(c, params({ pickup: east(ABDALI, 3000) }))).nearby.map(r => r.tier)).toEqual(['dropoff']);
    expect((await searchRides(c, params({ pickup: east(ABDALI, 3000), dropoff: east(UJ, 3000) }))).nearby.map(r => r.tier)).toEqual(['route']);
    // anywhere in Jordan the passenger is offered the ride, however far, as long as it goes their way
    expect((await searchRides(c, params({ pickup: [35.95, 31.80], dropoff: [35.85, 32.30] }))).nearby.map(r => r.id)).toEqual([4]);
  }));

  test('a ride going the other way is never offered', () => t(async c => {
    const res = await searchRides(c, params({ pickup: UJ, dropoff: ABDALI }));
    expect(res.rides).toEqual([]);
    expect(res.nearby).toEqual([]);
  }));

  test('a day with no ride going the same way falls back to the next 7 days', () => t(async c => {
    const todayOnly = params({ dropoff: east(UJ, 3000), dayEndUtc: new Date(Date.now() + 3600 * 1000) });
    expect((await searchRides(c, todayOnly)).nearby.map(r => r.id)).toEqual([4]);
  }));

  test('the order: near the pickup, near the dropoff, then the closest routes; a shorter walk first inside a tier', () => {
    const at = (id, coords) => ({ id, departure_at: new Date('2031-01-01T08:00:00Z'), rate_per_km: '0.040', seats_total: 3, route_wkt: `LINESTRING(${coords.map(([x, y]) => `${x} ${y}`).join(', ')})` });
    const pickup = [35.90, 31.95], dropoff = [35.90, 32.05]; // a trip due north
    const shift = (dx, from = 31.94, to = 32.06) => [[35.90 + dx, from], [35.90 + dx, to]];
    const list = nearbyMatches([
      at(1, shift(0.05)), // 5 km west of both ends: a close route
      at(2, [[35.90, 31.94], [35.90, 31.99], [35.95, 32.06]]), // passes the pickup, leaves the dropoff behind
      at(3, [[35.95, 31.94], [35.90, 32.01], [35.90, 32.06]]), // reaches only the dropoff
      at(4, shift(0.02)), // 2 km away: a closer route than ride 1
      at(5, shift(0, 32.06, 31.94)), // the right line, the wrong direction
      at(6, shift(0)), // an exact match: not part of this list
    ], pickup, dropoff, 1000);
    expect(list.map(r => [r.id, r.tier])).toEqual([[2, 'pickup'], [3, 'dropoff'], [4, 'route'], [1, 'route']]);
  });
});

describe('search against the seed data', () => {
  const now = () => new Date();
  const params = (over = {}) => ({ pickup: ABDALI, dropoff: UJ, dayStartUtc: now(), dayEndUtc: new Date(Date.now() + 3 * 24 * 3600 * 1000), now: now(), ...over });
  const near = ([lng, lat], dNorthM) => [lng, lat + dNorthM / 111320];
  const east = ([lng, lat], m) => [lng + m / (111320 * Math.cos((lat * Math.PI) / 180)), lat]; // the seeded route heads north, so east is almost perpendicular to it

  test('points along the available ride route return it, with driver, vehicle and fare range', () => t(async c => {
    const { rides, alternativeTimes } = await searchRides(c, params({ pickup: [35.8950, 31.9900], dropoff: [35.8880, 32.0190] }));
    expect(rides.map(r => r.id)).toEqual([4]);
    expect(alternativeTimes).toEqual([]);
    expect(rides[0]).toMatchObject({ driver_id: LAYLA, full_name: 'Layla Haddad', vehicle_model: 'Nissan Leaf', vehicle_color: 'White', vehicle_type: 'electric', rate_per_km: '0.040', seats_available: 2 });
    expect(rides[0].match.matched).toBe(true);
    expect(rides[0].fare.min).toBeLessThanOrEqual(rides[0].fare.max);
    expect(rides[0]).not.toHaveProperty('route_wkt');
  }));

  test('a pickup and dropoff within the 1 km match radius still match (500 m off the route)', () => t(async c => {
    const { rides } = await searchRides(c, params({ pickup: near(ABDALI, 500), dropoff: near(UJ, -500) }));
    expect(rides.map(r => r.id)).toEqual([4]);
  }));

  test('the swapped order passes the spatial prefilter but the exact check rejects it', () => t(async c => {
    const swapped = params({ pickup: UJ, dropoff: ABDALI });
    expect((await searchRepo.findCandidates(c, swapped)).map(r => r.id)).toEqual([4]); // the box check cannot see direction
    expect((await searchRides(c, swapped)).rides).toEqual([]);
  }));

  test('points far from the route return nothing, even though the prefilter may be close', () => t(async c => {
    // The test's own premise, measured on the stored road route: the pickup really is farther from R4 than the match radius.
    // If the seeded routes change again, this fails here, not as a confusing search result.
    const pickup = near(ABDALI, -3000); // 3 km south of Abdali
    const radiusKm = Number(await settingRepo.get(c, 'match_radius_km'));
    const r4 = turf.lineString((await rideRepo.findById(c, 4)).routeCoords);
    expect(turf.pointToLineDistance(turf.point(pickup), r4, { units: 'kilometers' })).toBeGreaterThan(radiusKm);
    expect((await searchRides(c, params({ pickup, dropoff: UJ }))).rides).toEqual([]);
    expect((await searchRides(c, params({ pickup: [36.5, 31.0], dropoff: [36.6, 31.1] }))).rides).toEqual([]);
  }));

  test('the match radius comes from the match_radius_km setting unless given', () => t(async c => {
    const p = params({ pickup: east(ABDALI, 1800), dropoff: UJ }); // about 1.6 km from the route
    expect((await searchRides(c, p)).rides).toEqual([]); // default radius is 1 km
    await settingRepo.update(c, 'match_radius_km', '2');
    const wider = await searchRides(c, p);
    expect(wider.rides.map(r => r.id)).toEqual([4]);
    expect(wider.rides[0].match.pickupDistanceM).toBeGreaterThan(1000);
    expect(wider.rides[0].match.pickupDistanceM).toBeLessThan(2000);
    expect((await searchRides(c, { ...p, radiusM: 1000 })).rides).toEqual([]); // an explicit radius wins over the setting
  }));

  test('a ride departing in 50 minutes is excluded; 61 minutes is included', () => t(async c => {
    await driverRepo.rejectVehicleChange(c, OMAR);
    const soon = await newRide(c, { driverId: OMAR, departureAt: new Date(Date.now() + min(50)), seats: 2 });
    const later = await newRide(c, { driverId: OMAR, departureAt: new Date(Date.now() + min(61)), seats: 2 });
    const ids = (await searchRepo.findCandidates(c, params())).map(r => r.id);
    expect(ids).not.toContain(soon);
    expect(ids).toContain(later);
    expect(ids).toContain(4);
  }));

  test('the 60-minute limit is exactly at now + 60 minutes (>=)', () => t(async c => {
    await driverRepo.rejectVehicleChange(c, OMAR);
    const fixedNow = new Date('2031-06-01T10:00:00Z');
    const exact = await newRide(c, { driverId: OMAR, departureAt: new Date('2031-06-01T11:00:00Z'), seats: 2 });
    const justUnder = await newRide(c, { driverId: OMAR, departureAt: new Date('2031-06-01T10:59:59Z'), seats: 2 });
    const p = params({ now: fixedNow, dayStartUtc: new Date('2031-06-01T00:00:00Z'), dayEndUtc: new Date('2031-06-02T00:00:00Z') });
    expect((await searchRepo.findCandidates(c, p)).map(r => r.id)).toEqual([exact]);
    expect((await searchRepo.findCandidates(c, p)).map(r => r.id)).not.toContain(justUnder);
  }));

  test('drivers do not see their own rides', () => t(async c => {
    expect((await searchRepo.findCandidates(c, params({ excludeDriverId: LAYLA }))).map(r => r.id)).toEqual([]);
    expect((await searchRepo.findCandidates(c, params({ excludeDriverId: OMAR }))).map(r => r.id)).toEqual([4]);
    expect((await searchRides(c, params({ excludeDriverId: LAYLA }))).rides).toEqual([]);
  }));

  test('the day window filters: a ride tomorrow is not found when searching today only', () => t(async c => {
    const todayOnly = params({ dayEndUtc: new Date(Date.now() + 12 * 3600 * 1000) });
    const res = await searchRides(c, todayOnly);
    expect(res.rides).toEqual([]);
    expect(res.alternativeTimes.map(r => r.id)).toEqual([4]); // FR07 exception 2: the next departures instead
  }));

  test('alternative times: the next 7 days, at most 5, earliest first, exact matches only', () => t(async c => {
    await driverRepo.rejectVehicleChange(c, OMAR);
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push(await newRide(c, { driverId: OMAR, seats: 2, departureAt: new Date(Date.now() + (2 + i) * 24 * 3600 * 1000), stops: [] }));
    await newRide(c, { driverId: OMAR, seats: 2, departureAt: new Date(Date.now() + 9 * 24 * 3600 * 1000) }); // beyond 7 days
    const alt = await searchRepo.findAlternativeTimes(c, params());
    expect(alt).toHaveLength(5);
    expect(alt.map(r => r.id)).toEqual([4, ids[0], ids[1], ids[2], ids[3]]);
    const sorted = alt.map(r => r.departure_at.getTime());
    expect([...sorted].sort((a, b) => a - b)).toEqual(sorted);
    const res = await searchRides(c, params({ dayEndUtc: new Date(Date.now() + 3600 * 1000) }));
    expect(res.alternativeTimes).toHaveLength(5);
  }));

  test('only available rides: full, in-progress, cancelled, expired and completed rides are never candidates', () => t(async c => {
    const all = await searchRepo.findCandidates(c, params({ dayStartUtc: new Date('2020-01-01T00:00:00Z'), dayEndUtc: new Date('2040-01-01T00:00:00Z'), now: new Date('2020-01-01T00:00:00Z'), pickup: [35.9370, 31.9520], dropoff: [35.8250, 31.9900] }));
    expect(all.map(r => r.id)).not.toContain(5); // R5 matches the route but is full
    await c.query("UPDATE ride SET status = 'cancelled', cancelled_by = 'driver', cancelled_at = UTC_TIMESTAMP() WHERE id = 4");
    expect((await searchRepo.findCandidates(c, params())).map(r => r.id)).toEqual([]);
  }));

  test('EXPLAIN lists sp_ride_route among the possible keys', () => t(async c => {
    for (let i = 0; i < 5; i++) await newRide(c);
    const p = params();
    const [plan] = await c.query(`EXPLAIN ${searchRepo.CANDIDATES_SQL}`, [p.now, p.dayStartUtc, p.dayEndUtc, null, null,
      'POLYGON((35.8 31.9, 36.0 31.9, 36.0 32.1, 35.8 32.1, 35.8 31.9))', 'POLYGON((35.8 31.9, 36.0 31.9, 36.0 32.1, 35.8 32.1, 35.8 31.9))']);
    const rideStep = plan.find(r => r.table === 'r');
    expect(rideStep.possible_keys).toContain('sp_ride_route');
  }));

  test('a search never changes data, and checks.sql still passes', () => t(async c => {
    await searchRides(c, params());
    await checksClean(c);
  }));
});

describe('ratingSummary', () => {
  test('the seed: Layla averages 4.5 over 2 ratings as a driver; Sara has 5 as a passenger; Khaled has none yet', () => t(async c => {
    expect(await ratingRepo.ratingSummary(c, LAYLA)).toEqual({ asDriver: { average: 4.5, count: 2 }, asPassenger: { average: null, count: 0 } });
    expect(await ratingRepo.ratingSummary(c, SARA)).toEqual({ asDriver: { average: null, count: 0 }, asPassenger: { average: 5, count: 1 } });
    expect(await ratingRepo.ratingSummary(c, 4)).toEqual({ asDriver: { average: null, count: 0 }, asPassenger: { average: null, count: 0 } });
    expect(await ratingRepo.ratingSummary(c, OMAR)).toEqual({ asDriver: { average: null, count: 0 }, asPassenger: { average: null, count: 0 } });
    expect(await ratingRepo.ratingSummary(c, 999999)).toEqual({ asDriver: { average: null, count: 0 }, asPassenger: { average: null, count: 0 } });
  }));

  test('new ratings change the average, rounded to 2 decimals; unrated bookings are not counted', () => t(async c => {
    await c.query('UPDATE booking SET rating_for_driver = 1 WHERE id = 3'); // Omar's booking 3 (R2 completed)
    await c.query('UPDATE booking SET rating_for_driver = 5 WHERE id = 14 OR id = 15'); // R8 and R9: Omar again
    await c.query('UPDATE booking SET rating_for_driver = 4 WHERE id = 16');
    const omar = await ratingRepo.ratingSummary(c, OMAR);
    expect(omar.asDriver).toEqual({ average: 3.75, count: 4 }); // (1 + 5 + 5 + 4) / 4
    await c.query('UPDATE booking SET rating_for_driver = 5 WHERE id = 3');
    await c.query('UPDATE booking SET rating_for_driver = 4 WHERE id = 14');
    await c.query('UPDATE booking SET rating_for_driver = 4 WHERE id = 15');
    expect((await ratingRepo.ratingSummary(c, OMAR)).asDriver).toEqual({ average: 4.25, count: 4 });
    await c.query('UPDATE booking SET rating_for_passenger = 3 WHERE id = 2'); // Khaled rated by Layla
    expect((await ratingRepo.ratingSummary(c, 4)).asPassenger).toEqual({ average: 3, count: 1 });
    await c.query('UPDATE booking SET rating_for_passenger = 2 WHERE id = 14'); // another booking of Khaled
    expect((await ratingRepo.ratingSummary(c, 4)).asPassenger).toEqual({ average: 2.5, count: 2 });
    await checksClean(c);
  }));

  test('a repeating decimal is rounded: ratings 5, 4 and 1 average 3.33', () => t(async c => {
    await c.query('UPDATE booking SET rating_for_driver = 1 WHERE id = 3');
    await c.query('UPDATE booking SET rating_for_driver = 4 WHERE id = 14');
    await c.query('UPDATE booking SET rating_for_driver = 5 WHERE id = 15');
    expect((await ratingRepo.ratingSummary(c, OMAR)).asDriver).toEqual({ average: 3.33, count: 3 });
  }));
});

test('the seeded database is unchanged after all rollbacks', async () => {
  const [[r]] = await pool.query(`SELECT (SELECT COUNT(*) FROM ride) AS rides, (SELECT COUNT(*) FROM booking) AS bookings,
    (SELECT setting_value FROM setting WHERE setting_key = 'rate_per_km_electric') AS rate, (SELECT COUNT(*) FROM driver_profile WHERE pending_vehicle IS NOT NULL) AS pending`);
  expect(r).toEqual({ rides: 10, bookings: 16, rate: '0.025', pending: 1 });
});
