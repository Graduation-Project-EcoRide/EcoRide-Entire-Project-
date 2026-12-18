// Phase 9: pure matching and fare-range functions (no database).
const { matchRoute, fareRange, toMills } = require('../src/services/matching');
const { roundRatioToStep } = require('../src/db/money');
const { METRES_PER_DEGREE_LAT } = require('../src/db/geo');

// A straight west-to-east route about 10 km long along latitude 31.95, a few points so it is a real polyline.
const LAT = 31.95;
const route = [[35.90, LAT], [35.93, LAT], [35.96, LAT], [35.99, LAT]];
const pt = (lng, dNorthM = 0) => [lng, LAT + dNorthM / METRES_PER_DEGREE_LAT];

describe('matchRoute', () => {
  test('points on the route, in order, match', () => {
    const m = matchRoute(route, pt(35.91), pt(35.98), 1000);
    expect(m.matched).toBe(true);
    expect(m.pickupDistanceM).toBeLessThan(1);
    expect(m.dropoffDistanceM).toBeLessThan(1);
    expect(m.pickupAlongKm).toBeLessThan(m.dropoffAlongKm);
    expect(m.segmentKm).toBeCloseTo(m.dropoffAlongKm - m.pickupAlongKm, 9);
    expect(m.segmentKm).toBeGreaterThan(6);
    expect(m.segmentKm).toBeLessThan(7);
  });

  test('a point 900 m from the route matches with a 1,000 m radius, 1,100 m does not', () => {
    const near = matchRoute(route, pt(35.91, 900), pt(35.98), 1000);
    expect(near.pickupDistanceM).toBeGreaterThan(890);
    expect(near.pickupDistanceM).toBeLessThan(910);
    expect(near.matched).toBe(true);
    const far = matchRoute(route, pt(35.91, 1100), pt(35.98), 1000);
    expect(far.pickupDistanceM).toBeGreaterThan(1090);
    expect(far.matched).toBe(false);
    // the same for the dropoff, and on the south side
    expect(matchRoute(route, pt(35.91), pt(35.98, -900), 1000).matched).toBe(true);
    expect(matchRoute(route, pt(35.91), pt(35.98, -1100), 1000).matched).toBe(false);
  });

  test('the reversed order (dropoff before pickup along the route) does not match', () => {
    expect(matchRoute(route, pt(35.98), pt(35.91), 1000).matched).toBe(false);
  });

  test('the same place for pickup and dropoff does not match', () => {
    expect(matchRoute(route, pt(35.95), pt(35.95), 1000).matched).toBe(false);
  });

  test('both points must be close: one near and one far does not match', () => {
    expect(matchRoute(route, pt(35.91), pt(35.98, 5000), 1000).matched).toBe(false);
    expect(matchRoute(route, pt(35.91, 5000), pt(35.98), 1000).matched).toBe(false);
  });

  test('the radius is used as given (500 m, 2,000 m)', () => {
    expect(matchRoute(route, pt(35.91, 700), pt(35.98), 500).matched).toBe(false);
    expect(matchRoute(route, pt(35.91, 700), pt(35.98), 2000).matched).toBe(true);
  });

  test('works on a bent route: order is by distance along the route, not by longitude', () => {
    const bent = [[35.90, 31.90], [35.95, 31.90], [35.95, 32.00], [35.90, 32.00]]; // a U shape
    const early = [35.92, 31.90], late = [35.92, 32.00];
    expect(matchRoute(bent, early, late, 500).matched).toBe(true);
    expect(matchRoute(bent, late, early, 500).matched).toBe(false);
  });

  test('refuses bad input', () => {
    expect(() => matchRoute([[35.9, 31.9]], pt(35.9), pt(35.95), 1000)).toThrow(TypeError);
    expect(() => matchRoute(route, pt(35.9), pt(35.95), 0)).toThrow(RangeError);
  });
});

describe('fareRange (FR21), results in cents', () => {
  test('10 km at 0.10 with 3 seats is 0.25 to 0.50', () => {
    expect(fareRange(10, 0.10, 3)).toEqual({ min: 25, max: 50 });
    expect(fareRange(10, '0.100', 3)).toEqual({ min: 25, max: 50 });
  });

  test('the document example: 20 km at 0.100', () => {
    expect(fareRange(20, '0.100', 3)).toEqual({ min: 50, max: 100 });
  });

  test('max uses 2 (rider + driver), min uses seats + 1', () => {
    expect(fareRange(12, '0.050', 1)).toEqual({ min: 30, max: 30 }); // one seat: both are km x rate / 2
    expect(fareRange(12, '0.050', 2)).toEqual({ min: 20, max: 30 });
    expect(fareRange(12, '0.050', 5)).toEqual({ min: 10, max: 30 });
  });

  test('both ends round to the nearest 0.05, halves up', () => {
    expect(fareRange(3.3, '0.040', 3)).toEqual({ min: 5, max: 5 }); // 3.3 c and 6.6 c -> 5 and 5
    expect(fareRange(1, '0.050', 1)).toEqual({ min: 5, max: 5 }); // 2.5 c: a half rounds up
    // F56: 1.25 c would round down to 0; a fare is never below 0.05, so neither end is either
    expect(fareRange(0.5, '0.050', 1)).toEqual({ min: 5, max: 5 });
    expect(fareRange(0, '0.040', 3)).toEqual({ min: 5, max: 5 });
    expect(fareRange(1, '0.025', 3)).toEqual({ min: 5, max: 5 }); // 0.6 c and 1.25 c, both raised to 0.05
    expect(fareRange(10, '0.025', 3)).toEqual({ min: 5, max: 15 }); // 6.25 c -> 5; 12.5 c -> 15 (a half rounds up)
    expect(fareRange(7.5, '0.040', 3)).toEqual({ min: 10, max: 15 }); // 30 c total: 7.5 c is a half, so it rounds up to 10; 15 c stays
  });

  test('min is never above max, for any seat count', () => {
    for (const seats of [1, 2, 3, 4, 6]) for (const km of [0.4, 1, 5.55, 12, 49.99]) {
      const r = fareRange(km, '0.050', seats);
      expect(r.min).toBeLessThanOrEqual(r.max);
      expect(r.min % 5).toBe(0);
      expect(r.max % 5).toBe(0);
    }
  });

  test('rates are exact: no float drift at 0.1, 0.07 and 0.033', () => {
    expect(toMills(0.1)).toBe(100);
    expect(toMills('0.07')).toBe(70);
    expect(toMills('0.033')).toBe(33);
    expect(toMills(1)).toBe(1000);
    expect(() => toMills('0.0505')).toThrow(TypeError);
    expect(() => toMills('abc')).toThrow(TypeError);
    expect(() => toMills(-1)).toThrow(TypeError);
  });

  test('refuses bad input', () => {
    expect(() => fareRange(-1, '0.1', 3)).toThrow(RangeError);
    expect(() => fareRange(NaN, '0.1', 3)).toThrow(RangeError);
    expect(() => fareRange(5, '0.1', 0)).toThrow(RangeError);
    expect(() => fareRange(5, '0.1', 2.5)).toThrow(RangeError);
  });
});

describe('roundRatioToStep (exact rounding used by fareRange)', () => {
  test('rounds a fraction without floats, halves up', () => {
    expect(roundRatioToStep(83, 1, 5)).toBe(85);
    expect(roundRatioToStep(25, 10, 5)).toBe(5); // 2.5 -> 5
    expect(roundRatioToStep(24, 10, 5)).toBe(0); // 2.4 -> 0
    expect(roundRatioToStep(250, 100, 5)).toBe(5);
    expect(roundRatioToStep(0, 7, 5)).toBe(0);
    expect(roundRatioToStep(10, 3, 5)).toBe(5); // 3.33 -> 5
    expect(roundRatioToStep(1, 3, 5)).toBe(0);
  });

  test('refuses non-integers and non-positive denominators', () => {
    expect(() => roundRatioToStep(1.5, 2)).toThrow(TypeError);
    expect(() => roundRatioToStep(1, 0)).toThrow(RangeError);
    expect(() => roundRatioToStep(1, 2, 0)).toThrow(RangeError);
  });
});
