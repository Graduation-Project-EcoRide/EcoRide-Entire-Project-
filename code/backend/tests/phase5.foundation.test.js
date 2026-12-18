// Phase 5: shared foundation under src/ (config, rules, pool, transactions, money, geo, errors, settings).
const config = require('../src/config');
const rules = require('../src/config/rules');
const { createPool, pool: defaultPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const money = require('../src/db/money');
const geo = require('../src/db/geo');
const { mapDbError, mapErrors, DbError } = require('../src/db/errors');
const settingRepo = require('../src/db/settingRepo');

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); await defaultPool.end(); });

const OTP_PHONE = '+962791999001';
afterEach(async () => { await pool.query('DELETE FROM otp_code WHERE phone = ?', [OTP_PHONE]); });
const otpCount = async () => (await pool.query('SELECT COUNT(*) AS n FROM otp_code WHERE phone = ?', [OTP_PHONE]))[0][0].n;
const insertOtp = conn => conn.query("INSERT INTO otp_code (phone, purpose, code_hash, expires_at) VALUES (?, 'register', ?, UTC_TIMESTAMP() + INTERVAL 5 MINUTE)", [OTP_PHONE, 'x'.repeat(60)]);

describe('config', () => {
  test('loads the five database settings from .env', () => {
    expect(Object.keys(config.db).sort()).toEqual(['host', 'name', 'password', ...(process.env.DB_PORT ? ['port'] : []), 'testName', 'user']); // port only when the optional DB_PORT is set
    expect(config.db.user).toBe('ecoride_app');
    expect(config.db.name).toBe('ecoride');
    expect(config.db.testName).toBe('ecoride_test');
  });

  test('throws naming the missing keys, and never prints a value', () => {
    expect(() => config.loadConfig({})).toThrow(/DB_HOST, DB_APP_USER, DB_APP_PASSWORD, DB_NAME, DB_TEST_NAME/);
    let message = '';
    try { config.loadConfig({ DB_HOST: 'h', DB_APP_USER: 'u', DB_APP_PASSWORD: 'SECRET-VALUE', DB_NAME: 'n' }); } catch (e) { message = e.message; }
    expect(message).toMatch(/DB_TEST_NAME/);
    expect(message).not.toMatch(/SECRET-VALUE/);
  });

  test('an empty value counts as missing', () => {
    expect(() => config.loadConfig({ DB_HOST: 'h', DB_APP_USER: 'u', DB_APP_PASSWORD: '', DB_NAME: 'n', DB_TEST_NAME: 't' })).toThrow(/DB_APP_PASSWORD/);
  });
});

describe('rules', () => {
  test('the document constants have the agreed values', () => {
    expect(rules).toMatchObject({
      MAX_PENDING_PER_PASSENGER: 3, MAX_PENDING_PER_RIDE: 8, MAX_ACTIVE_RIDES: 4, MAX_STOPS: 5, ARRIVED_RADIUS_M: 150, MAX_STOP_DETOUR_KM: 15,
      OSRM_FALLBACK_FACTOR: 1.3, DEPOSIT_JOD: '1.00', FARE_ROUNDING_CENTS: 5, MIN_FARE_CENTS: 5, RIDE_FEE_CAP_PERCENT: 20, LATE_COMPENSATION: '1.00', SEARCH_MIN_LEAD_MIN: 60,
      DEPARTURE_MIN_LEAD_MIN: 90, DEPARTURE_MAX_LEAD_DAYS: 7, REQUEST_EXPIRY_HOURS: 12, REQUEST_EXPIRY_BEFORE_DEP_MIN: 30,
      BOOKING_WINDOW_EXTRA_MIN: 30, START_EARLY_MIN: 15, START_LATE_MIN: 30, NO_SHOW_WAIT_MIN: 10, END_PROMPT_EXTRA_MIN: 30,
      AUTO_END_EXTRA_MIN: 120, GPS_GAP_MIN: 5, GPS_MIN_INTERVAL_SEC: 4, GPS_MAX_ACCURACY_M: 50, GPS_MIN_MOVE_KM: 0.01, GPS_MAX_SPEED_KMH: 200, FREE_CANCEL_AFTER_ACCEPT_MIN: 15, FREE_CANCEL_MIN_BEFORE_DEP_MIN: 60,
      FREE_CANCEL_EARLY_HOURS: 9, DRIVER_FREE_REMOVE_MIN: 10, DRIVER_FREE_CANCEL_HOURS: 12, LATE_CANCEL_FLAG_COUNT: 3,
      LATE_CANCEL_FLAG_DAYS: 30, UNPAID_DEFAULT_HOURS: 24, CASH_AUTO_PAID_HOURS: 24, CHAT_RETENTION_MONTHS: 1, CHAT_MAX_CHARS: 1000,
      NO_SHOW_DISPUTE_HOURS: 48, CASH_NOSHOW_DECISION_DAYS: 3, OTP_DIGITS: 5, OTP_TTL_MIN: 5, OTP_MAX_ATTEMPTS: 5, OTP_RESEND_SEC: 60,
      OTP_MAX_PER_15MIN: 3, OTP_MAX_PER_DAY: 5, LOGIN_MAX_FAILS: 5, TOPUP_TARGET_HOURS: 4,
    });
    expect(rules.REVERIFY_REMINDER_DAYS).toEqual([30, 7]);
    expect(Object.keys(rules)).toHaveLength(51); // 44 from the database roadmap + MAX_STOPS (B14, F31) + the 3 GPS constants (B18, F4, F44) + GPS_MAX_SPEED_KMH (review after B26) + MIN_FARE_CENTS and RIDE_FEE_CAP_PERCENT (F56)
  });

  test('is frozen, and holds none of the 8 admin settings', () => {
    expect(Object.isFrozen(rules)).toBe(true);
    expect(Object.isFrozen(rules.REVERIFY_REMINDER_DAYS)).toBe(true);
    expect(() => { 'use strict'; rules.DEPOSIT_JOD = '2.00'; }).toThrow();
    for (const k of Object.keys(rules)) expect(k).not.toMatch(/RATE_PER_KM|^EF_|COMMISSION|DRIVER_MIN_BALANCE|MATCH_RADIUS/);
  });
});

describe('pool', () => {
  test('every connection is UTC and signed in as ecoride_app on ecoride_test', async () => {
    // 8 parallel queries force several physical connections
    const rows = await Promise.all(Array.from({ length: 8 }, () => pool.query('SELECT @@session.time_zone AS tz, CURRENT_USER() AS u, DATABASE() AS db, CONNECTION_ID() AS id')));
    for (const [[r]] of rows) {
      expect(r.tz).toBe('+00:00');
      expect(r.u).toMatch(/^ecoride_app@/);
      expect(r.db).toBe('ecoride_test');
    }
    expect(new Set(rows.map(([[r]]) => r.id)).size).toBeGreaterThan(1);
  });

  test('DATETIME values are read as UTC and DECIMAL values come back as strings', async () => {
    const [[r]] = await pool.query("SELECT TIMESTAMP('2026-01-01 10:00:00') AS t, CAST(0.1 AS DECIMAL(10,2)) AS d");
    expect(r.t.toISOString()).toBe('2026-01-01T10:00:00.000Z');
    expect(r.d).toBe('0.10');
    const [[u]] = await pool.query('SELECT wallet_balance FROM `user` WHERE id = 1');
    expect(typeof u.wallet_balance).toBe('string');
  });

  test('the default pool is configured for the real database (not connected here: tests use ecoride_test only)', () => {
    const c = defaultPool.pool.config.connectionConfig;
    expect(c).toMatchObject({ database: 'ecoride', user: 'ecoride_app', timezone: 'Z', decimalNumbers: false });
    expect(defaultPool.pool.config.connectionLimit).toBe(10);
    expect(defaultPool.pool._allConnections.length).toBe(0);
  });
});

describe('withTransaction', () => {
  test('commits and returns the callback result', async () => {
    const result = await withTransaction(pool, async conn => { await insertOtp(conn); return 'done'; });
    expect(result).toBe('done');
    expect(await otpCount()).toBe(1);
  });

  test('rolls back when the callback throws, and rethrows the same error', async () => {
    const boom = new Error('boom');
    await expect(withTransaction(pool, async conn => { await insertOtp(conn); throw boom; })).rejects.toBe(boom);
    expect(await otpCount()).toBe(0);
  });

  test('rolls back when a statement fails', async () => {
    await expect(withTransaction(pool, async conn => {
      await insertOtp(conn);
      await conn.query('INSERT INTO setting (setting_key, setting_value) VALUES (?, ?)', ['ef_petrol', '9']); // duplicate key
    })).rejects.toMatchObject({ errno: 1062 });
    expect(await otpCount()).toBe(0);
  });

  test('always releases the connection (a pool of 1 keeps working after success and after a throw)', async () => {
    const one = createPool(config.db.testName, { connectionLimit: 1 });
    try {
      const within = p => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('connection leaked')), 3000); })]).finally(() => clearTimeout(t)); };
      await within(withTransaction(one, async () => 1));
      await expect(within(withTransaction(one, async () => { throw new Error('x'); }))).rejects.toThrow('x');
      await within(withTransaction(one, async () => 2));
      expect(one.pool._allConnections.length).toBe(1);
    } finally { await one.end(); }
  });
});

describe('money', () => {
  test('toCents and fromCents', () => {
    expect(money.toCents('0.10')).toBe(10);
    expect(money.toCents('1.00')).toBe(100);
    expect(money.toCents('-3.5')).toBe(-350);
    expect(money.toCents(5)).toBe(500);
    expect(money.toCents('0.100')).toBe(10); // trailing zeros of a 3-decimal rate are fine
    expect(money.fromCents(30)).toBe('0.30');
    expect(money.fromCents(-350)).toBe('-3.50');
    expect(money.fromCents(5)).toBe('0.05');
    expect(money.fromCents(0)).toBe('0.00');
  });

  test('no floating point drift: fromCents(toCents("0.10") * 3) is 0.30', () => {
    expect(money.fromCents(money.toCents('0.10') * 3)).toBe('0.30');
    expect(0.1 * 3).not.toBe(0.3); // the float problem this module avoids
  });

  test('rejects bad input', () => {
    expect(() => money.toCents('abc')).toThrow(TypeError);
    expect(() => money.toCents('1.005')).toThrow(RangeError);
    expect(() => money.toCents('')).toThrow(TypeError);
    expect(() => money.fromCents(1.5)).toThrow(TypeError);
    expect(() => money.roundToStep(10, 0)).toThrow(RangeError);
    expect(() => money.minCents()).toThrow(TypeError);
    expect(() => money.minCents(1, 2.5)).toThrow(TypeError);
  });

  test('roundToStep rounds to the nearest 0.05 and halves go up', () => {
    expect(money.roundToStep(83, 5)).toBe(85);
    expect(money.roundToStep(33, 5)).toBe(35);
    expect(money.roundToStep(32, 5)).toBe(30);
    expect(money.roundToStep(0, 5)).toBe(0);
    expect(money.roundToStep(85, 5)).toBe(85);
    expect(money.roundToStep(83)).toBe(85); // the default step is 5
    expect(money.roundToStep(2, 5)).toBe(0);
    expect(money.roundToStep(3, 5)).toBe(5);
    expect(money.roundToStep(-3, 5)).toBe(-5);
  });

  test('minCents', () => {
    expect(money.minCents(140, 100, 250)).toBe(100);
    expect(money.minCents(7)).toBe(7);
  });
});

describe('geo', () => {
  test('pointWkt, lineWkt and parseLineWkt', () => {
    expect(geo.pointWkt([35.9093, 31.9632])).toBe('POINT(35.9093 31.9632)');
    expect(geo.lineWkt([[35.9, 31.9], [36, 32]])).toBe('LINESTRING(35.9 31.9, 36 32)');
    expect(geo.parseLineWkt('LINESTRING(35.9 31.9,36 32)')).toEqual([[35.9, 31.9], [36, 32]]);
    expect(() => geo.pointWkt([200, 0])).toThrow(RangeError);
    expect(() => geo.pointWkt([1])).toThrow(TypeError);
    expect(() => geo.pointWkt([NaN, 1])).toThrow(TypeError);
    expect(() => geo.lineWkt([[1, 1]])).toThrow(TypeError);
    expect(() => geo.parseLineWkt('POINT(1 1)')).toThrow(TypeError);
  });

  test('a point round-trips through MySQL in lng/lat order to 6 decimals', async () => {
    const [[r]] = await pool.query(`SELECT ${geo.pointOut('p', 'p')} FROM (SELECT ${geo.GEO_IN} AS p) t`, [geo.pointWkt([35.9093, 31.9632])]);
    expect(r.p_lng).toBeCloseTo(35.9093, 6);
    expect(r.p_lat).toBeCloseTo(31.9632, 6);
  });

  test('a route round-trips through MySQL', async () => {
    const coords = [[35.9066, 31.964], [35.88, 31.99], [35.8451, 32.017]];
    const [[r]] = await pool.query(`SELECT ${geo.routeOut('route', 'route')} FROM (SELECT ${geo.GEO_IN} AS route) t`, [geo.lineWkt(coords)]);
    const back = geo.parseLineWkt(r.route);
    expect(back).toHaveLength(3);
    back.forEach((c, i) => { expect(c[0]).toBeCloseTo(coords[i][0], 6); expect(c[1]).toBeCloseTo(coords[i][1], 6); });
  });

  test('stored ride routes read back in lng/lat order (seed ride 1 starts in Zarqa)', async () => {
    const [[r]] = await pool.query(`SELECT ${geo.routeOut('route', 'route')} FROM ride WHERE id = 1`);
    expect(geo.parseLineWkt(r.route)[0]).toEqual([36.088, 32.0728]);
  });

  test('SQL snippets refuse anything that is not an identifier', () => {
    expect(() => geo.pointOut('p; DROP TABLE user')).toThrow();
    expect(() => geo.routeOut('r', 'a b')).toThrow();
    expect(geo.pointOut('r.start_point', 'start')).toBe('ST_Longitude(r.start_point) AS start_lng, ST_Latitude(r.start_point) AS start_lat');
    expect(geo.routeOut('r.route')).toBe("ST_AsText(r.route, 'axis-order=long-lat') AS route");
  });

  test('boxAround(1000 m) contains a point 900 m away (north and east) and not one 1,500 m away', async () => {
    const centre = [35.9093, 31.9632];
    const [lng, lat] = centre;
    const north = d => [lng, lat + d / geo.METRES_PER_DEGREE_LAT];
    const east = d => [lng + d / (geo.METRES_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180)), lat];
    const contains = async point => (await pool.query(`SELECT ST_Contains(${geo.GEO_IN}, ${geo.GEO_IN}) AS inside`, [geo.boxAround(centre, 1000), geo.pointWkt(point)]))[0][0].inside;
    expect(await contains(centre)).toBe(1);
    expect(await contains(north(900))).toBe(1);
    expect(await contains(east(900))).toBe(1);
    expect(await contains(north(1500))).toBe(0);
    expect(await contains(east(1500))).toBe(0);
  });

  test('the box is about 2 km wide and 2 km tall, and a real distance check agrees', async () => {
    const centre = [35.9093, 31.9632];
    const [[r]] = await pool.query(`SELECT ST_Distance(${geo.GEO_IN}, ${geo.GEO_IN}) AS m`, [geo.pointWkt(centre), geo.pointWkt([centre[0], centre[1] + 1000 / geo.METRES_PER_DEGREE_LAT])]);
    expect(r.m).toBeGreaterThan(995);
    expect(r.m).toBeLessThan(1005);
    expect(() => geo.boxAround(centre, 0)).toThrow(RangeError);
  });

  test('MBRIntersects with the box finds seed ride 1 near its start (spatial prefilter)', async () => {
    const [rows] = await pool.query(`SELECT id FROM ride WHERE MBRIntersects(route, ${geo.GEO_IN}) ORDER BY id`, [geo.boxAround([36.088, 32.0728], 500)]);
    expect(rows.map(r => r.id)).toEqual(expect.arrayContaining([1, 8]));
  });
});

describe('errors', () => {
  test('maps the four MySQL error numbers (and 1216) to application codes', () => {
    expect(mapDbError({ errno: 1062, sqlMessage: "Duplicate entry 'x' for key 'user.uq_user_phone'" })).toMatchObject({ code: 'CONFLICT', constraint: 'uq_user_phone' });
    expect(mapDbError({ errno: 3819, sqlMessage: "Check constraint 'chk_user_held' is violated." })).toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_user_held' });
    expect(mapDbError({ errno: 1644, sqlMessage: 'audit_log is append-only' })).toMatchObject({ code: 'IMMUTABLE' });
    expect(mapDbError({ errno: 1452, sqlMessage: 'Cannot add or update a child row: a foreign key constraint fails (`ecoride`.`ride`, CONSTRAINT `fk_ride_driver` ...)' })).toMatchObject({ code: 'NOT_FOUND_REF', constraint: 'fk_ride_driver' });
    expect(mapDbError({ errno: 1216, sqlMessage: 'Cannot add or update a child row: a foreign key constraint fails' })).toMatchObject({ code: 'NOT_FOUND_REF' });
  });

  test('other errors pass through unchanged', () => {
    const e = new Error('other'); e.errno = 1064;
    expect(mapDbError(e)).toBe(e);
    const plain = new Error('plain');
    expect(mapDbError(plain)).toBe(plain);
    expect(mapDbError(undefined)).toBeUndefined();
  });

  test('real MySQL errors: duplicate key, CHECK, trigger and missing parent', async () => {
    const user = (phone, extra = {}) => ['INSERT INTO `user` (full_name, phone, password_hash, held_balance) VALUES (?, ?, ?, ?)', ['T', phone, 'x'.repeat(60), extra.held ?? 0]];
    const run = sql => withTransaction(pool, conn => mapErrors(() => conn.query(...sql)));
    const dup = await run(user('+962791000001')).catch(e => e);
    expect(dup).toBeInstanceOf(DbError);
    expect(dup).toMatchObject({ code: 'CONFLICT', constraint: 'uq_user_phone', errno: 1062 });
    const chk = await run(user('+962791999002', { held: -1 })).catch(e => e);
    expect(chk).toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_user_held' });
    const imm = await withTransaction(pool, conn => mapErrors(() => conn.query("UPDATE audit_log SET reason = 'x' WHERE id = 1"))).catch(e => e);
    expect(imm).toMatchObject({ code: 'IMMUTABLE', errno: 1644 });
    const fk = await run(['INSERT INTO ride (driver_id, start_address, start_point, end_address, end_point, route, departure_at, est_duration_min, rate_per_km, vehicle_type, seats_total, seats_available) VALUES (999999, "a", ST_GeomFromText("POINT(1 1)", 4326), "b", ST_GeomFromText("POINT(2 2)", 4326), ST_GeomFromText("LINESTRING(1 1, 2 2)", 4326), UTC_TIMESTAMP(), 10, 0.04, "electric", 3, 3)', []]).catch(e => e);
    expect(fk).toMatchObject({ code: 'NOT_FOUND_REF' });
  });

  test('mapErrors passes a successful result through', async () => {
    expect(await mapErrors(async () => 42)).toBe(42);
  });
});

describe('settingRepo', () => {
  test('getAll returns the 8 keys with the seeded values (as strings)', async () => {
    expect(await settingRepo.getAll(pool)).toEqual({
      commission_per_ride: '0.10', driver_min_balance: '5.00', ef_electric: '0.080', ef_hybrid: '0.110', ef_petrol: '0.170',
      match_radius_km: '1', rate_per_km_electric: '0.025', rate_per_km_hybrid: '0.050',
    });
  });

  test('get returns one value, and throws for an unknown key', async () => {
    expect(await settingRepo.get(pool, 'rate_per_km_electric')).toBe('0.025');
    await expect(settingRepo.get(pool, 'deposit_amount')).rejects.toThrow(/Unknown setting/);
  });

  test('works on a connection as well as on a pool', async () => {
    const conn = await pool.getConnection();
    try { expect(await settingRepo.get(conn, 'match_radius_km')).toBe('1'); } finally { conn.release(); }
  });
});
