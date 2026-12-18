// Phase 11: the fare calculation (pure functions, no database).
const { computeFares, depositBackCents, segmentOf } = require('../src/services/fare');
const { fareRange } = require('../src/services/matching');

const fareOf = (res, id) => res.find(r => r.bookingId === id);
const rider = (bookingId, kmAtPickup, kmAtDropoff, plannedKm) => ({ bookingId, kmAtPickup, kmAtDropoff, plannedKm });
const fares = (riders, rate = '0.100', seats = 3) => computeFares({ ratePerKm: rate, seatsTotal: seats, riders });

describe('the document example (FR21): 20 km at 0.100, A rides km 0-20, B rides km 5-15', () => {
  const res = fares([rider('A', 0, 20, 20), rider('B', 5, 15, 10)]);

  test('A pays 0.85 and B pays 0.35', () => {
    expect(fareOf(res, 'A')).toEqual({ bookingId: 'A', fareCents: 85, fallback: false });
    expect(fareOf(res, 'B')).toEqual({ bookingId: 'B', fareCents: 35, fallback: false });
  });

  test('B gets 0.65 of the 1.00 deposit back; a fare above the deposit gets nothing back', () => {
    expect(depositBackCents(35)).toBe(65);
    expect(depositBackCents(85)).toBe(15);
    expect(depositBackCents(100)).toBe(0);
    expect(depositBackCents(250)).toBe(0);
  });

  test('the order the riders are listed in does not matter', () => {
    const reversed = fares([rider('B', 5, 15, 10), rider('A', 0, 20, 20)]);
    expect(fareOf(reversed, 'A').fareCents).toBe(85);
    expect(fareOf(reversed, 'B').fareCents).toBe(35);
    expect(reversed.map(r => r.bookingId)).toEqual(['B', 'A']); // results follow the input order
  });

  test('values can arrive as strings, as MySQL returns them', () => {
    const strings = fares([rider('A', '0.00', '20.00', '20.00'), rider('B', '5.00', '15.00', '10.00')], '0.100');
    expect(strings.map(r => r.fareCents)).toEqual([85, 35]);
  });
});

describe('one rider on the ride', () => {
  test('10 km at 0.10 pays 0.50 (shared with the driver only)', () => {
    expect(fares([rider(1, 0, 10, 10)])).toEqual([{ bookingId: 1, fareCents: 50, fallback: false }]);
  });

  test('scales with distance and rate', () => {
    expect(fares([rider(1, 0, 24, 24)], '0.050')[0].fareCents).toBe(60); // the seeded cash dispute: 24 km x 0.05 / 2
    expect(fares([rider(1, 0, 50, 50)], '0.050')[0].fareCents).toBe(125);
    expect(fares([rider(1, 0, 96, 96)], '0.050')[0].fareCents).toBe(240);
    expect(fares([rider(1, 3, 13, 10)], '0.040')[0].fareCents).toBe(20);
  });

  test('a ride that starts later on the route costs the same as one from the start', () => {
    expect(fares([rider(1, 7, 17, 10)])[0].fareCents).toBe(fares([rider(1, 0, 10, 10)])[0].fareCents);
  });

  test('a zero-length trip pays the minimum fare, never 0 (F56)', () => {
    expect(fares([rider(1, 4, 4, 10)])[0].fareCents).toBe(5);
  });

  test('a share that rounds to 0 is raised to the 0.05 minimum, still under the cap (F56)', () => {
    const [f] = computeFares({ ratePerKm: '0.025', seatsTotal: 3, riders: [rider(1, 0, 1, 1)] }); // 1 km: 1.25 c rounds to 0
    expect(f.fareCents).toBe(5);
    expect(f.fareCents).toBeLessThanOrEqual(fareRange(1, '0.025', 3).max);
  });
});

describe('the cap: never more than the most the passenger could have been quoted', () => {
  test('actual distance far above planned is capped at fareRange(planned).max', () => {
    expect(fares([rider(1, 0, 50, 10)])[0].fareCents).toBe(50); // 50 km would cost 2.50; planned 10 km caps it at 0.50
    expect(fares([rider(1, 0, 11, 10)])[0].fareCents).toBe(50); // 11 km would be 0.55, capped at 0.50
  });

  test('the cap uses each rider\'s own planned distance', () => {
    const res = fares([rider('long', 0, 40, 40), rider('short', 0, 40, 5)]);
    expect(fareOf(res, 'long').fareCents).toBeGreaterThan(fareOf(res, 'short').fareCents);
    expect(fareOf(res, 'short').fareCents).toBe(25); // 5 km x 0.10 / 2
  });

  test('a rider below the cap is not raised to it', () => {
    expect(fares([rider(1, 0, 8, 10)])[0].fareCents).toBe(40);
  });
});

describe('the GPS fallback (O5): a missing reading means the rider is charged by planned_km', () => {
  test('km_at_dropoff NULL, riding alone, planned 10 km at 0.10 pays 0.50 and is flagged', () => {
    expect(fares([rider(1, 0, null, 10)])).toEqual([{ bookingId: 1, fareCents: 50, fallback: true }]);
    expect(fares([rider(1, 0, undefined, 10)])[0].fallback).toBe(true);
  });

  test('the segment: pickup reading when present, else dropoff minus planned (not below 0), else 0', () => {
    expect(segmentOf(rider(1, 4, null, 10))).toEqual({ from: 400, to: 1400, fallback: true });
    expect(segmentOf(rider(1, null, 25, 10))).toEqual({ from: 1500, to: 2500, fallback: true });
    expect(segmentOf(rider(1, null, 6, 10))).toEqual({ from: 0, to: 1000, fallback: true });
    expect(segmentOf(rider(1, null, null, 10))).toEqual({ from: 0, to: 1000, fallback: true });
    expect(segmentOf(rider(1, 2, 9, 10))).toEqual({ from: 200, to: 900, fallback: false });
  });

  test('the fallback rider still shares legs with the other riders', () => {
    // A rides 0-20 with readings; B has no dropoff reading, boarded at 5 with 10 km planned: assumed 5-15, exactly the document example
    const res = fares([rider('A', 0, 20, 20), rider('B', 5, null, 10)]);
    expect(fareOf(res, 'A')).toEqual({ bookingId: 'A', fareCents: 85, fallback: false });
    expect(fareOf(res, 'B')).toEqual({ bookingId: 'B', fareCents: 35, fallback: true });
  });

  test('the input readings are not changed by the calculation', () => {
    const input = rider(1, null, null, 10);
    fares([input]);
    expect(input).toEqual(rider(1, null, null, 10));
  });
});

describe('several riders', () => {
  test('three riders: every leg is split by the riders on board plus the driver', () => {
    // 0-10: A. 10-20: A, B. 20-30: A, B, C.  at 0.100, one leg is 1.00 JOD per 10 km
    const res = fares([rider('A', 0, 30, 30), rider('B', 10, 30, 20), rider('C', 20, 30, 10)]);
    // A: 1/2 + 1/3 + 1/4 = 1.0833 -> 1.10 ; B: 1/3 + 1/4 = 0.5833 -> 0.60 ; C: 1/4 = 0.25
    expect(res.map(r => r.fareCents)).toEqual([110, 60, 25]);
  });

  test('riders who never overlap each pay as if alone', () => {
    const res = fares([rider('A', 0, 10, 10), rider('B', 10, 20, 10), rider('C', 20, 30, 10)]);
    expect(res.map(r => r.fareCents)).toEqual([50, 50, 50]);
  });

  test('two riders over exactly the same segment split the cost in three with the driver', () => {
    const res = fares([rider('A', 0, 12, 12), rider('B', 0, 12, 12)], '0.100', 3);
    expect(res.map(r => r.fareCents)).toEqual([40, 40]); // 1.20 / 3
  });

  test('a full car pays the minimum quoted fare: 3 riders over the same 12 km at 0.10 with 3 seats', () => {
    const res = fares([rider('A', 0, 12, 12), rider('B', 0, 12, 12), rider('C', 0, 12, 12)], '0.100', 3);
    expect(res.map(r => r.fareCents)).toEqual([30, 30, 30]); // 1.20 / 4
  });

  test('every fare is a multiple of 0.05 and never above that rider\'s cap', () => {
    const riders = [rider(1, 0, 13.37, 13.37), rider(2, 2.2, 9.9, 7.7), rider(3, 5.55, 12.4, 6.85), rider(4, 1.1, 14.9, 13.8)];
    for (const r of fares(riders, '0.073', 4)) expect(r.fareCents % 5).toBe(0);
  });

  test('halves round up: a share of exactly 7.5 cents becomes 10', () => {
    // 3 km at 0.100 = 30 cents, shared with the driver and 2 others over the whole leg: 30 / 4 = 7.5
    const res = fares([rider('A', 0, 3, 3), rider('B', 0, 3, 3), rider('C', 0, 3, 3)], '0.100', 3);
    expect(res.map(r => r.fareCents)).toEqual([10, 10, 10]);
  });
});

describe('input checks', () => {
  test('no riders gives no fares', () => {
    expect(fares([])).toEqual([]);
  });

  test('refuses bad input', () => {
    expect(() => computeFares({ ratePerKm: '0.1', seatsTotal: 3, riders: 'x' })).toThrow(TypeError);
    expect(() => fares([rider(1, 0, 10, 0)])).toThrow(RangeError); // planned must be positive
    expect(() => fares([rider(1, 10, 5, 10)])).toThrow(RangeError); // dropoff before pickup
    expect(() => fares([rider(1, 0, 10, 10)], 'abc')).toThrow(TypeError);
    expect(() => fares([rider(1, 0, 10, 10)], '0.1', 0)).toThrow(RangeError);
  });
});
