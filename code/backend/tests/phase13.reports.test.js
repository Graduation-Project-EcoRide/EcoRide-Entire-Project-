// Phase 13: reports. Every expected number below was worked out by hand from the Phase 4 seed (see the comments).
//
// Completed rides in the seed (ended_at, vehicle, actual_km, passengers' km):
//   R1  2026-10-12 08:20  electric  20.00 km   booking 1: 0 -> 20 = 20, booking 2: 5 -> 15 = 10          passengers 30.00   commission 0.10
//   R2  2026-10-20 09:30  hybrid    10.00 km   booking 3: pickup 0, dropoff NULL -> planned 10.00        passengers 10.00   commission 0.10
//   R8  2026-11-15 10:10  hybrid    24.00 km   booking 14: 0 -> 24                                      passengers 24.00   commission 0.10
//   R9  2026-11-18 09:05  hybrid    50.00 km   booking 15: 0 -> 50                                      passengers 50.00   commission 0.10
//   R10 2026-11-22 08:40  hybrid    96.00 km   booking 16: 0 -> 96                                      passengers 96.00   commission 0.10
// Emission factors in the seed: petrol 0.170, hybrid 0.110, electric 0.080 (kg CO2 per km).
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const reportRepo = require('../src/db/reportRepo');
const settingRepo = require('../src/db/settingRepo');
const walletRepo = require('../src/db/walletRepo');
const { computeCarbon, carbonReport } = require('../src/services/carbon');
const { completeRide } = require('../src/services/completion');
const S = require('./helpers/scenario');

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); });
async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}
const d = iso => new Date(iso);
const ALL = [d('2026-09-01T00:00:00Z'), d('2027-01-01T00:00:00Z')];
const OCT = [d('2026-10-01T00:00:00Z'), d('2026-11-01T00:00:00Z')];
const NOV = [d('2026-11-01T00:00:00Z'), d('2026-12-01T00:00:00Z')];
const EMPTY = [d('2025-01-01T00:00:00Z'), d('2025-02-01T00:00:00Z')];
const EF = { ef_petrol: '0.170', ef_hybrid: '0.110', ef_electric: '0.080' };

describe('revenue', () => {
  test('the seed: 5 completed rides were charged 0.10 each = 0.50, none reversed', () => t(async c => {
    expect(await reportRepo.revenue(c, ...ALL)).toEqual({ revenueCents: 50, grossCents: 50, reversedCents: 0, ridesCharged: 5, reversals: 0 });
  }));

  test('by month: October has R1 and R2, November has R8, R9 and R10', () => t(async c => {
    expect(await reportRepo.revenue(c, ...OCT)).toMatchObject({ revenueCents: 20, ridesCharged: 2 });
    expect(await reportRepo.revenue(c, ...NOV)).toMatchObject({ revenueCents: 30, ridesCharged: 3 });
  }));

  test('the range is [from, to): a commission created exactly at "from" counts, exactly at "to" does not', () => t(async c => {
    // R1's commission was created at 2026-10-12 08:20:00
    expect((await reportRepo.revenue(c, d('2026-10-12T08:20:00Z'), d('2026-10-13T00:00:00Z'))).ridesCharged).toBe(1);
    expect((await reportRepo.revenue(c, d('2026-10-12T08:20:01Z'), d('2026-10-13T00:00:00Z'))).ridesCharged).toBe(0);
    expect((await reportRepo.revenue(c, d('2026-10-12T00:00:00Z'), d('2026-10-12T08:20:00Z'))).ridesCharged).toBe(0);
    expect((await reportRepo.revenue(c, d('2026-10-12T00:00:00Z'), d('2026-10-12T08:20:01Z'))).ridesCharged).toBe(1);
  }));

  test('an empty range, and a range where "to" is before "from", give zeros', () => t(async c => {
    const zero = { revenueCents: 0, grossCents: 0, reversedCents: 0, ridesCharged: 0, reversals: 0 };
    expect(await reportRepo.revenue(c, ...EMPTY)).toEqual(zero);
    expect(await reportRepo.revenue(c, ALL[1], ALL[0])).toEqual(zero);
  }));

  test('the seeded reversals are of compensations, so they are not subtracted', () => t(async c => {
    expect((await reportRepo.revenue(c, ...NOV)).reversals).toBe(0); // rows 20 and 21 (11 November) reverse compensations
  }));

  test('a reversed commission is subtracted in the range where the reversal was made, not in the earlier one', () => t(async c => {
    const [[commission]] = await c.query("SELECT id FROM wallet_transaction WHERE type = 'commission' AND ride_id = 1");
    await walletRepo.reverse(c, { txId: commission.id, adminId: 3, note: 'Commission charged by mistake', now: d('2026-11-20T10:00:00Z') });
    expect(await reportRepo.revenue(c, ...OCT)).toMatchObject({ revenueCents: 20, reversedCents: 0 }); // October is not rewritten
    expect(await reportRepo.revenue(c, ...NOV)).toEqual({ revenueCents: 20, grossCents: 30, reversedCents: 10, ridesCharged: 3, reversals: 1 }); // 0.30 - 0.10
    expect(await reportRepo.revenue(c, ...ALL)).toMatchObject({ revenueCents: 40, grossCents: 50, reversedCents: 10 });
  }));

  test('reversals of other kinds of rows (a fare, a compensation) never change revenue', () => t(async c => {
    const [[fare]] = await c.query("SELECT id FROM wallet_transaction WHERE type = 'fare' AND user_id = 3 LIMIT 1");
    await walletRepo.reverse(c, { txId: fare.id, adminId: 3, note: 'wrong fare', now: d('2026-11-21T10:00:00Z') });
    expect((await reportRepo.revenue(c, ...NOV)).revenueCents).toBe(30);
  }));

  test('other ledger rows never leak into revenue: top-ups, withdrawals, fares, deposit forfeits and compensations', () => t(async c => {
    const u = await S.newUser(c, '10.00'); // a completed top-up of 10.00 is written by the helper
    await walletRepo.requestWithdrawal(c, { userId: u, amountCents: 300, payoutName: 'N', payoutAlias: 'a', isApprovedDriver: true, now: d('2026-11-25T10:00:00Z') });
    const [[w]] = await c.query("SELECT id FROM wallet_transaction WHERE user_id = ? AND type = 'withdrawal'", [u]);
    await walletRepo.completeWithdrawal(c, w.id, 3);
    expect(await reportRepo.revenue(c, ...ALL)).toEqual({ revenueCents: 50, grossCents: 50, reversedCents: 0, ridesCharged: 5, reversals: 0 });
    expect(await reportRepo.revenue(c, d('2000-01-01T00:00:00Z'), d('2100-01-01T00:00:00Z'))).toMatchObject({ grossCents: 50 }); // all time: still only the 5 commissions
  }));

  test('a new ride completed through the real flow adds the commission from the setting at that moment', () => t(async c => {
    await settingRepo.update(c, 'commission_per_ride', '0.12');
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 20 }], { rate: '0.100' }); // a fare of 1.00, so the cap (20%) is above the setting
    const when = d('2031-06-01T10:45:00Z');
    await completeRide(c, rideId, 'driver', '20.00', when);
    expect(await reportRepo.revenue(c, d('2031-06-01T00:00:00Z'), d('2031-06-02T00:00:00Z'))).toMatchObject({ revenueCents: 12, ridesCharged: 1 });
    expect((await reportRepo.revenue(c, ...ALL)).revenueCents).toBe(50); // the seed period is unchanged
  }));

  test('the months add up to the whole range', () => t(async c => {
    const [o, n, all] = [await reportRepo.revenue(c, ...OCT), await reportRepo.revenue(c, ...NOV), await reportRepo.revenue(c, ...ALL)];
    expect(o.revenueCents + n.revenueCents).toBe(all.revenueCents);
    expect(o.ridesCharged + n.ridesCharged).toBe(all.ridesCharged);
  }));
});

describe('activeUsers (O2: completed a ride as passenger or driver in the 12 months before the end date)', () => {
  test('the seed at 1 December 2026: passengers 3, 4, 6, 7 and drivers 1, 2 = 6 users', () => t(async c => {
    expect(await reportRepo.activeUsers(c, d('2026-12-01T00:00:00Z'))).toBe(6);
  }));

  test('passengers with only pending, cancelled, rejected, expired or no-show bookings are not active', () => t(async c => {
    const p1 = await S.newUser(c, '3.00'), p2 = await S.newUser(c, '3.00');
    const ride = await S.newRide(c, { seats: 3, departureAt: d('2026-11-30T10:00:00Z') });
    await S.acceptPassenger(c, ride, { passenger: p1, arrive: false }); // accepted, never completed
    const bookingRepo = require('../src/db/bookingRepo');
    await walletRepo.hold(c, p2, walletRepo.DEPOSIT_CENTS);
    const pending = await bookingRepo.createPending(c, { rideId: ride, passengerId: p2, pickup: S.place('a', S.PICKUP), dropoff: S.place('b', S.DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: d('2026-11-29T10:00:00Z') });
    await bookingRepo.cancelPending(c, pending, 'passenger', 'x', d('2026-11-29T11:00:00Z'));
    // the seed already has the no-show (Nour), the rejected and expired bookings, the lone pending request and Lina: still 6 active users
    expect(await reportRepo.activeUsers(c, d('2026-12-01T00:00:00Z'))).toBe(6);
  }));

  test('the end date is excluded: at exactly 08:20:00 on 12 October only booking 2 (08:05) counts; one second later bookings 1 and R1 count too', () => t(async c => {
    expect(await reportRepo.activeUsers(c, d('2026-10-12T08:20:00Z'))).toBe(1); // passenger 4 only: b1 and R1 complete at exactly 08:20:00
    expect(await reportRepo.activeUsers(c, d('2026-10-12T08:20:01Z'))).toBe(3); // + passenger 3 and driver 1
  }));

  test('the window is 12 months: R1 and its bookings (12 October 2026) drop out exactly 12 months later', () => t(async c => {
    expect(await reportRepo.activeUsers(c, d('2027-10-12T08:20:00Z'))).toBe(6); // the lower edge is included: users 1 and 3 still count
    expect(await reportRepo.activeUsers(c, d('2027-10-12T08:20:01Z'))).toBe(4); // gone: users 1 (Layla) and 3 (Sara); left 2, 4, 6, 7
    expect(await reportRepo.activeUsers(c, d('2028-01-01T00:00:00Z'))).toBe(0); // everything is older than 12 months
  }));

  test('before the first completed ride, and for a range with nothing, the answer is 0', () => t(async c => {
    expect(await reportRepo.activeUsers(c, d('2025-01-01T00:00:00Z'))).toBe(0);
    expect(await reportRepo.activeUsers(c, d('2026-10-01T00:00:00Z'))).toBe(0);
  }));

  test('a user who is both a passenger and a driver is counted once; a driver of a ride nobody booked still counts', () => t(async c => {
    const before = await reportRepo.activeUsers(c, d('2031-07-01T00:00:00Z')); // nothing in 2031 yet, the seed is more than 12 months older
    expect(before).toBe(0);
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10 }]);
    await completeRide(c, rideId, 'driver', '10.00', d('2031-06-01T10:45:00Z'));
    expect(await reportRepo.activeUsers(c, d('2031-07-01T00:00:00Z'))).toBe(2); // the driver (Layla) and the passenger
    // Layla also rides as a passenger on another driver's ride: still 2 people
    const other = await S.newRide(c, { driver: 2, departureAt: d('2031-06-02T10:00:00Z') });
    await S.acceptPassenger(c, other, { passenger: 1, plannedKm: 5 });
    const empty = await S.newRide(c); // a ride nobody booked: its driver (Layla) is already counted
    await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [d('2031-06-03T10:00:00Z'), empty]);
    await completeRide(c, empty, 'driver', '3.00', d('2031-06-03T10:30:00Z'));
    expect(await reportRepo.activeUsers(c, d('2031-07-01T00:00:00Z'))).toBe(2);
    expect(boarded).toHaveLength(1);
  }));

  test('cancelled, expired and in-progress rides make nobody active; completing the one in progress does', () => t(async c => {
    const end = d('2031-07-01T00:00:00Z');
    const cancelled = await S.newRide(c);
    const p = await S.newUser(c, '3.00');
    const b = await S.acceptPassenger(c, cancelled, { passenger: p, arrive: false });
    await require('../src/db/bookingRepo').cancelAccepted(c, b.id, 'driver', 'x', d('2031-05-30T10:00:00Z'));
    await require('../src/db/rideRepo').cancel(c, cancelled, 'driver', 'x', d('2031-05-30T10:00:00Z'));
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 10 }]); // started, with a passenger on board
    const expired = await S.newRide(c, { departureAt: d('2031-05-01T10:00:00Z') });
    await require('../src/db/rideRepo').expireOne(c, expired, d('2031-05-02T00:00:00Z'));
    expect(await reportRepo.activeUsers(c, end)).toBe(0);
    await completeRide(c, rideId, 'driver', '10.00', d('2031-06-01T10:45:00Z'));
    expect(await reportRepo.activeUsers(c, end)).toBe(2); // its driver and its passenger
  }));
});

describe('completedRides', () => {
  test('the seed: 5 rides, 1 electric (R1) and 4 hybrid', () => t(async c => {
    expect(await reportRepo.completedRides(c, ...ALL)).toEqual({ total: 5, byVehicleType: { electric: 1, hybrid: 4 } });
  }));

  test('by month: October 1 electric + 1 hybrid, November 3 hybrid', () => t(async c => {
    expect(await reportRepo.completedRides(c, ...OCT)).toEqual({ total: 2, byVehicleType: { electric: 1, hybrid: 1 } });
    expect(await reportRepo.completedRides(c, ...NOV)).toEqual({ total: 3, byVehicleType: { electric: 0, hybrid: 3 } });
  }));

  test('an empty range returns zeros with both vehicle types present', () => t(async c => {
    expect(await reportRepo.completedRides(c, ...EMPTY)).toEqual({ total: 0, byVehicleType: { electric: 0, hybrid: 0 } });
  }));

  test('the range is [from, to) on ended_at', () => t(async c => {
    expect((await reportRepo.completedRides(c, d('2026-10-12T08:20:00Z'), d('2026-10-12T08:20:01Z'))).total).toBe(1);
    expect((await reportRepo.completedRides(c, d('2026-10-12T08:20:01Z'), d('2026-10-13T00:00:00Z'))).total).toBe(0);
    expect((await reportRepo.completedRides(c, d('2026-10-12T00:00:00Z'), d('2026-10-12T08:20:00Z'))).total).toBe(0);
  }));

  test('only completed rides count: not the ride in progress, the cancelled, the expired, the available or the full ones', () => t(async c => {
    const [[all]] = await c.query('SELECT COUNT(*) AS n FROM ride');
    expect(all.n).toBe(10); // 10 rides in the seed, 5 of them completed
    expect((await reportRepo.completedRides(c, d('2000-01-01T00:00:00Z'), d('2100-01-01T00:00:00Z'))).total).toBe(5);
  }));

  test('a ride completed now is counted in its own vehicle type', () => t(async c => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 10 }]);
    await completeRide(c, rideId, 'driver', '10.00', d('2031-06-01T10:45:00Z'));
    expect(await reportRepo.completedRides(c, d('2031-06-01T00:00:00Z'), d('2031-06-02T00:00:00Z'))).toEqual({ total: 1, byVehicleType: { electric: 1, hybrid: 0 } });
  }));

  test('the months add up to the whole range', () => t(async c => {
    const [o, n, all] = [await reportRepo.completedRides(c, ...OCT), await reportRepo.completedRides(c, ...NOV), await reportRepo.completedRides(c, ...ALL)];
    expect(o.total + n.total).toBe(all.total);
    expect(o.byVehicleType.hybrid + n.byVehicleType.hybrid).toBe(all.byVehicleType.hybrid);
  }));
});

describe('carbonInputs', () => {
  test('one row per completed ride with the car\'s km and the passengers\' km, falling back to planned_km (O5)', () => t(async c => {
    expect(await reportRepo.carbonInputs(c, ...ALL)).toEqual([
      { rideId: 1, vehicleType: 'electric', actualKm: '31.21', passengerKm: '42.74' }, // 31.21 + 11.53
      { rideId: 2, vehicleType: 'hybrid', actualKm: '12.01', passengerKm: '12.01' }, // dropoff reading missing: planned 12.01
      { rideId: 8, vehicleType: 'hybrid', actualKm: '33.38', passengerKm: '33.38' },
      { rideId: 9, vehicleType: 'hybrid', actualKm: '57.56', passengerKm: '57.56' },
      { rideId: 10, vehicleType: 'hybrid', actualKm: '83.48', passengerKm: '83.48' },
    ]);
  }));

  test('a range selects the rides by ended_at', () => t(async c => {
    expect((await reportRepo.carbonInputs(c, ...OCT)).map(r => r.rideId)).toEqual([1, 2]);
    expect((await reportRepo.carbonInputs(c, ...NOV)).map(r => r.rideId)).toEqual([8, 9, 10]);
    expect(await reportRepo.carbonInputs(c, ...EMPTY)).toEqual([]);
  }));

  test('a completed ride nobody rode with has 0.00 passenger km; cancelled, rejected and no-show bookings are not counted', () => t(async c => {
    const empty = await S.newRide(c);
    await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [d('2031-06-01T10:00:00Z'), empty]);
    await completeRide(c, empty, 'driver', '3.50', d('2031-06-01T10:30:00Z'));
    const [row] = await reportRepo.carbonInputs(c, d('2031-06-01T00:00:00Z'), d('2031-06-02T00:00:00Z'));
    expect(row).toEqual({ rideId: empty, vehicleType: 'electric', actualKm: '3.50', passengerKm: '0.00' });
  }));

  test('a ride that completes with a cancelled and a no-show booking on it counts only the passenger who rode', () => t(async c => {
    const bookingRepo = require('../src/db/bookingRepo');
    const rideRepo = require('../src/db/rideRepo');
    const ride = await S.newRide(c, { seats: 3 });
    const rider = await S.acceptPassenger(c, ride, { plannedKm: 12 });
    const cancelled = await S.acceptPassenger(c, ride, { plannedKm: 30, arrive: false });
    await bookingRepo.cancelAccepted(c, cancelled.id, 'passenger', 'x', d('2031-06-01T08:00:00Z')); // keeps its planned 30 km on the row
    const noShow = await S.acceptPassenger(c, ride, { plannedKm: 40 }); // arrived at 09:55
    expect(await rideRepo.start(c, ride, S.DEP)).toBe(1);
    await S.board(c, rider.id, '0.00');
    expect(await bookingRepo.markNoShow(c, noShow.id, d('2031-06-01T10:10:00Z'))).toBe(1);
    await completeRide(c, ride, 'driver', '12.00', d('2031-06-01T10:30:00Z'));
    const [row] = await reportRepo.carbonInputs(c, d('2031-06-01T00:00:00Z'), d('2031-06-02T00:00:00Z'));
    expect(row).toEqual({ rideId: ride, vehicleType: 'electric', actualKm: '12.00', passengerKm: '12.00' }); // not 12 + 30 + 40
  }));

  test('only completed bookings count: R3 (in progress, Sara on board, Nour a no-show) is not in the report at all', () => t(async c => {
    expect((await reportRepo.carbonInputs(c, d('2000-01-01T00:00:00Z'), d('2100-01-01T00:00:00Z'))).map(r => r.rideId)).not.toContain(3);
  }));

  test('a booking with both readings uses their difference; with a missing reading it uses planned_km', () => t(async c => {
    await c.query('UPDATE booking SET km_at_dropoff = 7.50, km_at_pickup = 2.00 WHERE id = 3'); // ride 2: 5.50 instead of the planned 12.01
    expect((await reportRepo.carbonInputs(c, ...OCT)).find(r => r.rideId === 2).passengerKm).toBe('5.50');
    await c.query('UPDATE booking SET km_at_pickup = NULL WHERE id = 3');
    expect((await reportRepo.carbonInputs(c, ...OCT)).find(r => r.rideId === 2).passengerKm).toBe('12.01');
  }));
});

describe('computeCarbon (pure)', () => {
  test('the document\'s example ride: electric, 20 km, riders 20 km and 10 km -> person-km 50, baseline 8.50, actual 1.60, avoided 6.90', () => {
    const res = computeCarbon([{ rideId: 1, vehicleType: 'electric', actualKm: '20.00', passengerKm: '30.00' }], EF);
    expect(res.rides[0]).toEqual({ rideId: 1, vehicleType: 'electric', actualKm: 20, passengerKm: 30, personKm: 50, baselineKg: 8.5, actualKg: 1.6, avoidedKg: 6.9 });
    expect(res.totals).toMatchObject({ rides: 1, personKm: 50, baselineKg: 8.5, actualKg: 1.6, avoidedKg: 6.9 });
  });

  test('co2PerPersonKm = total actual / total person-km, compared with petrol', () => {
    const res = computeCarbon([{ rideId: 1, vehicleType: 'electric', actualKm: '20.00', passengerKm: '30.00' }], EF);
    expect(res.totals.co2PerPersonKm).toBeCloseTo(1.6 / 50, 12); // 0.032 kg per person-km
    expect(res.totals.petrolFactor).toBe(0.17);
    expect(res.totals.percentBelowPetrol).toBeCloseTo((1 - 0.032 / 0.17) * 100, 9); // about 81 % below petrol
  });

  test('hybrid and electric use their own factor; the baseline always uses petrol', () => {
    const res = computeCarbon([
      { rideId: 1, vehicleType: 'electric', actualKm: '10.00', passengerKm: '10.00' }, { rideId: 2, vehicleType: 'hybrid', actualKm: '10.00', passengerKm: '10.00' }], EF);
    expect(res.rides.map(r => [r.baselineKg, r.actualKg, r.avoidedKg])).toEqual([[3.4, 0.8, 2.6], [3.4, 1.1, 2.3]]);
    expect(res.totals).toMatchObject({ personKm: 40, baselineKg: 6.8, actualKg: 1.9, avoidedKg: 4.9 });
  });

  test('a ride with no passengers still counts the driver as one person (avoided = driver km x (petrol - vehicle))', () => {
    const res = computeCarbon([{ rideId: 9, vehicleType: 'hybrid', actualKm: '12.50', passengerKm: '0.00' }], EF);
    expect(res.rides[0]).toMatchObject({ personKm: 12.5, baselineKg: 2.125, actualKg: 1.375, avoidedKg: 0.75 });
  });

  test('exact arithmetic: no float drift with awkward factors and distances', () => {
    const res = computeCarbon([{ rideId: 1, vehicleType: 'electric', actualKm: '33.33', passengerKm: '66.67' }], { ef_petrol: '0.173', ef_hybrid: '0.113', ef_electric: '0.073' });
    expect(res.rides[0].personKm).toBe(100);
    expect(res.rides[0].baselineKg).toBe(17.3);
    expect(res.rides[0].actualKg).toBe(2.43309);
    expect(res.rides[0].avoidedKg).toBe(14.86691);
  });

  test('no rides gives zeros', () => {
    const res = computeCarbon([], EF);
    expect(res.rides).toEqual([]);
    expect(res.totals).toEqual({ rides: 0, actualKm: 0, passengerKm: 0, personKm: 0, baselineKg: 0, actualKg: 0, avoidedKg: 0, co2PerPersonKm: 0, petrolFactor: 0.17, percentBelowPetrol: 0 });
  });

  test('an unknown vehicle type is an error', () => {
    expect(() => computeCarbon([{ rideId: 1, vehicleType: 'diesel', actualKm: '1.00', passengerKm: '1.00' }], EF)).toThrow(/vehicle type diesel/);
  });
});

describe('carbonReport (rides + the current settings)', () => {
  test('the seed, hand-checked: 5 rides, person-km 446.81, baseline 75.9577, actual 23.0041, avoided 52.9536', () => t(async c => {
    // person-km: R1 31.21+42.74=73.95, R2 12.01+12.01=24.02, R8 33.38+33.38=66.76, R9 57.56+57.56=115.12, R10 83.48+83.48=166.96 -> 446.81
    // baseline (x 0.170): 12.5715 + 4.0834 + 11.3492 + 19.5704 + 28.3832                                                       -> 75.9577
    // actual: R1 31.21 x 0.080 = 2.4968; R2 12.01 x 0.110 = 1.3211; R8 33.38 x 0.110 = 3.6718; R9 57.56 x 0.110 = 6.3316; R10 83.48 x 0.110 = 9.1828 -> 23.0041
    const res = await carbonReport(c, ...ALL);
    expect(res.rides.map(r => [r.rideId, r.personKm, r.baselineKg, r.actualKg, r.avoidedKg])).toEqual([
      [1, 73.95, 12.5715, 2.4968, 10.0747], [2, 24.02, 4.0834, 1.3211, 2.7623], [8, 66.76, 11.3492, 3.6718, 7.6774], [9, 115.12, 19.5704, 6.3316, 13.2388],
      [10, 166.96, 28.3832, 9.1828, 19.2004]]);
    expect(res.totals).toMatchObject({ rides: 5, personKm: 446.81, baselineKg: 75.9577, actualKg: 23.0041, avoidedKg: 52.9536 });
    expect(res.totals.co2PerPersonKm).toBeCloseTo(23.0041 / 446.81, 12);
  }));

  test('October only is the shared-leg ride R1 plus the fallback ride', () => t(async c => {
    const res = await carbonReport(c, ...OCT);
    expect(res.totals).toMatchObject({ rides: 2, personKm: 97.97, baselineKg: 16.6549, actualKg: 3.8179, avoidedKg: 12.837 });
  }));

  test('the factors are the CURRENT settings: change them and the report changes', () => t(async c => {
    await settingRepo.update(c, 'ef_petrol', '0.200');
    await settingRepo.update(c, 'ef_electric', '0.050');
    const res = await carbonReport(c, ...OCT);
    expect(res.rides[0]).toMatchObject({ rideId: 1, baselineKg: 14.79, actualKg: 1.5605, avoidedKg: 13.2295 }); // 73.95 x 0.2, 31.21 x 0.05
    expect(res.totals.petrolFactor).toBe(0.2);
  }));

  test('an empty range returns zeros', () => t(async c => {
    const res = await carbonReport(c, ...EMPTY);
    expect(res.rides).toEqual([]);
    expect(res.totals).toMatchObject({ rides: 0, personKm: 0, baselineKg: 0, actualKg: 0, avoidedKg: 0, co2PerPersonKm: 0 });
  }));

  test('the months add up to the whole range, and the totals are the sum of the rides', () => t(async c => {
    const [o, n, all] = [await carbonReport(c, ...OCT), await carbonReport(c, ...NOV), await carbonReport(c, ...ALL)];
    expect(Math.round(o.totals.personKm * 100) + Math.round(n.totals.personKm * 100)).toBe(Math.round(all.totals.personKm * 100)); // whole hundredths: no float drift
    expect(o.totals.avoidedKg + n.totals.avoidedKg).toBeCloseTo(all.totals.avoidedKg, 9);
    expect(all.rides.reduce((s, r) => s + r.avoidedKg, 0)).toBeCloseTo(all.totals.avoidedKg, 9);
  }));
});

test('reports only read: the seeded database is unchanged afterwards', async () => {
  await reportRepo.revenue(pool, ...ALL); await reportRepo.activeUsers(pool, ALL[1]); await reportRepo.completedRides(pool, ...ALL); await carbonReport(pool, ...ALL);
  const [[r]] = await pool.query('SELECT (SELECT COUNT(*) FROM wallet_transaction) AS ledger, (SELECT COUNT(*) FROM ride) AS rides, (SELECT COUNT(*) FROM booking) AS bookings');
  expect(r).toEqual({ ledger: 35, rides: 10, bookings: 16 });
});
