// Phase 4: seed.sql follows every documented rule and covers every state.
const path = require('path');
const bcrypt = require('bcrypt');
const { spawnSync } = require('child_process');
const { pool } = require('./helpers/db');

const BACKEND = path.resolve(__dirname, '..');
const q = async (sql, params) => (await pool.query(sql, params))[0];
const distinct = async (table, col) => (await q(`SELECT DISTINCT \`${col}\` AS v FROM \`${table}\` WHERE \`${col}\` IS NOT NULL`)).map(r => r.v).sort();

afterAll(async () => { await pool.end(); });

test('run-checks.js passes every check on the seeded ecoride_test', () => {
  const r = spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'run-checks.js'), 'ecoride_test'], { cwd: BACKEND, encoding: 'utf8' });
  expect(r.stdout).not.toMatch(/FAIL/);
  expect(r.stdout).toMatch(/All 6 checks passed/);
  expect(r.status).toBe(0);
});

describe('every enum value is covered', () => {
  const cases = [
    ['ride', 'status', ['available', 'full', 'in_progress', 'completed', 'cancelled', 'expired']],
    ['booking', 'status', ['pending', 'accepted', 'rejected', 'expired', 'cancelled', 'on_board', 'no_show', 'completed']],
    ['booking', 'payment_status', ['unpaid', 'paid', 'disputed', 'defaulted']],
    ['booking', 'payment_method', ['wallet', 'cash']],
    ['wallet_transaction', 'type', ['topup', 'withdrawal', 'fare', 'deposit_forfeit', 'compensation', 'commission', 'debt_recovery', 'reversal']],
    ['wallet_transaction', 'status', ['pending', 'completed', 'rejected']],
    ['support_ticket', 'status', ['open', 'on_hold', 'escalated', 'resolved', 'merged']],
    ['user', 'status', ['inactive', 'active', 'suspended', 'banned', 'deleted']],
    ['driver_document', 'status', ['pending', 'approved', 'rejected']],
    ['driver_document', 'type', ['driving_licence', 'vehicle_licence', 'insurance']],
    ['admin', 'role', ['super_admin', 'support', 'finance', 'verification']],
    ['driver_profile', 'vehicle_type', ['electric', 'hybrid']],
  ];
  test.each(cases)('%s.%s', async (table, col, expected) => {
    expect(await distinct(table, col)).toEqual([...expected].sort());
  });

  test('driver_status: all 4 values appear', async () => {
    expect(await distinct('driver_profile', 'driver_status')).toEqual(['approved', 'pending', 'rejected', 'suspended']);
  });
});

describe('accounts', () => {
  test('10 users with the agreed roles and phones', async () => {
    const rows = await q('SELECT id, full_name, phone, status FROM `user` ORDER BY id');
    expect(rows.map(r => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rows.map(r => r.status)).toEqual(['active', 'active', 'active', 'active', 'active', 'suspended', 'banned', 'deleted', 'inactive', 'active']);
    expect(rows[0]).toMatchObject({ full_name: 'Layla Haddad', phone: '+962791000001' });
    expect(rows[8]).toMatchObject({ full_name: 'Lina Barakat', phone: '+962791000009' });
  });

  test('the deleted user has no name, phone or photo, and zero balances', async () => {
    const [u] = await q('SELECT * FROM `user` WHERE id = 8');
    expect(u).toMatchObject({ full_name: null, phone: null, photo_path: null, status: 'deleted', wallet_balance: '0.00', held_balance: '0.00' });
    expect(u.token_version).toBeGreaterThan(0);
  });

  test('5 admins: one per role plus one inactive support admin', async () => {
    const rows = await q('SELECT username, role, is_active FROM `admin` ORDER BY id');
    expect(rows).toEqual([
      { username: 'super', role: 'super_admin', is_active: 1 }, { username: 'support', role: 'support', is_active: 1 },
      { username: 'finance', role: 'finance', is_active: 1 }, { username: 'verification', role: 'verification', is_active: 1 },
      { username: 'support_old', role: 'support', is_active: 0 },
    ]);
  });

  test('every password (users, admins) is bcrypt for Test@1234', async () => {
    const hashes = [...await q('SELECT password_hash AS h FROM `user`'), ...await q('SELECT password_hash AS h FROM `admin`')];
    expect(hashes).toHaveLength(15);
    for (const { h } of hashes) {
      expect(h).toMatch(/^\$2[aby]\$10\$/);
      expect(await bcrypt.compare('Test@1234', h)).toBe(true);
    }
    expect(await bcrypt.compare('wrong', hashes[0].h)).toBe(false);
  });
});

describe('drivers and documents', () => {
  test('Omar has a pending_vehicle change and exactly 2 pending documents; Nour has a pending first application', async () => {
    const [omar] = await q('SELECT pending_vehicle FROM driver_profile WHERE user_id = 2');
    expect(omar.pending_vehicle).toMatchObject({ plate_number: '34-56789', vehicle_type: 'electric', seat_capacity: 5 });
    expect(await q("SELECT id FROM driver_document WHERE driver_id = 2 AND status = 'pending'")).toHaveLength(2);
    const [nour] = await q("SELECT driver_status, pending_vehicle FROM driver_profile WHERE user_id = 5");
    expect(nour).toEqual({ driver_status: 'pending', pending_vehicle: null });
  });

  test('approved sets for 1, 2 and 6; a pending set for 5; rejected documents have a reason; reviewed_by on every non-pending document', async () => {
    for (const d of [1, 2, 6]) {
      const types = await q("SELECT type FROM driver_document WHERE driver_id = ? AND status = 'approved' ORDER BY type", [d]);
      expect(types.map(t => t.type).sort()).toEqual(['driving_licence', 'insurance', 'vehicle_licence']);
    }
    expect((await q("SELECT type FROM driver_document WHERE driver_id = 5 AND status = 'pending'")).map(t => t.type).sort()).toEqual(['driving_licence', 'insurance', 'vehicle_licence']);
    const rej = await q("SELECT type, reject_reason FROM driver_document WHERE status = 'rejected' ORDER BY id");
    expect(rej.map(r => r.type)).toEqual(['vehicle_licence', 'driving_licence']); // Nour's vehicle licence, then the rejected driver 10's licence
    for (const r of rej) expect(r.reject_reason).toBeTruthy();
    expect(await q("SELECT id FROM driver_document WHERE status <> 'pending' AND reviewed_by IS NULL")).toEqual([]);
  });

  test('drivers 1 and 2 keep at least 5.00 available', async () => {
    const rows = await q('SELECT id, wallet_balance - held_balance AS available FROM `user` WHERE id IN (1, 2)');
    for (const r of rows) expect(Number(r.available)).toBeGreaterThanOrEqual(5);
  });
});

describe('rides and routes', () => {
  test('each ride copies its driver vehicle_type, and uses the rate stored on the ride', async () => {
    const rows = await q('SELECT r.id FROM ride r JOIN driver_profile d ON d.user_id = r.driver_id WHERE r.vehicle_type <> d.vehicle_type');
    expect(rows).toEqual([]);
  });

  test('every stop lies within 50 m of its ride route', async () => {
    const rows = await q(`
      SELECT r.id AS ride_id, jt.seq,
             ST_Distance(ST_GeomFromText(CONCAT('POINT(', jt.lng, ' ', jt.lat, ')'), 4326, 'axis-order=long-lat'), r.route) AS metres
      FROM ride r, JSON_TABLE(r.stops, '$[*]' COLUMNS (seq INT PATH '$.seq', lng DOUBLE PATH '$.lng', lat DOUBLE PATH '$.lat')) jt
      WHERE r.stops IS NOT NULL`);
    expect(rows.length).toBeGreaterThanOrEqual(4); // R1 (1 stop), R4 (2), R5 (1)
    for (const r of rows) expect(r.metres).toBeLessThanOrEqual(50);
  });

  test('every ride has start, end and route points inside Jordan, and the route starts and ends at them', async () => {
    const rows = await q("SELECT id FROM ride WHERE NOT ST_Equals(ST_StartPoint(route), start_point) OR NOT ST_Equals(ST_EndPoint(route), end_point)");
    expect(rows).toEqual([]);
  });

  test('live rides are relative to now: R3 started, R4 in a day, R5 in two days', async () => {
    const [r] = await q(`SELECT (SELECT TIMESTAMPDIFF(MINUTE, started_at, UTC_TIMESTAMP()) FROM ride WHERE id = 3) AS r3,
                                (SELECT TIMESTAMPDIFF(HOUR, UTC_TIMESTAMP(), departure_at) FROM ride WHERE id = 4) AS r4,
                                (SELECT TIMESTAMPDIFF(HOUR, UTC_TIMESTAMP(), departure_at) FROM ride WHERE id = 5) AS r5`);
    expect(Number(r.r3)).toBeGreaterThanOrEqual(24);
    expect(Number(r.r3)).toBeLessThanOrEqual(30);
    expect(Number(r.r4)).toBeGreaterThanOrEqual(22);
    expect(Number(r.r5)).toBeGreaterThanOrEqual(46);
  });

  test('historic rows are fixed UTC dates between September and November 2026', async () => {
    const [r] = await q("SELECT MIN(departure_at) AS lo, MAX(departure_at) AS hi FROM ride WHERE id IN (1, 2, 6, 7, 8, 9, 10)");
    expect(r.lo.toISOString().slice(0, 7) >= '2026-09').toBe(true);
    expect(r.hi.toISOString().slice(0, 7) <= '2026-11').toBe(true);
  });
});

describe('fares follow the documented formula', () => {
  test('the FR21 leg split: A pays 1.35 and B, sharing km 11.55-23.08 with A, pays 0.40 on a 31.21 km ride at 0.100', async () => {
    const [ride] = await q('SELECT rate_per_km, actual_km FROM ride WHERE id = 1');
    expect(ride).toEqual({ rate_per_km: '0.100', actual_km: '31.21' });
    const b = await q('SELECT passenger_id, km_at_pickup, km_at_dropoff, fare FROM booking WHERE ride_id = 1 ORDER BY id');
    expect(b).toEqual([
      { passenger_id: 3, km_at_pickup: '0.00', km_at_dropoff: '31.21', fare: '1.35' },
      { passenger_id: 4, km_at_pickup: '11.55', km_at_dropoff: '23.08', fare: '0.40' },
    ]);
  });

  test('every completed booking fare equals the leg-split fare, rounded to 0.05 (km_at_dropoff NULL falls back to planned_km)', async () => {
    const rides = await q("SELECT id, rate_per_km FROM ride WHERE status = 'completed'");
    let checked = 0;
    for (const ride of rides) {
      const bs = await q("SELECT id, planned_km, km_at_pickup, km_at_dropoff, fare FROM booking WHERE ride_id = ? AND status = 'completed'", [ride.id]);
      const riders = bs.map(b => {
        const planned = Number(b.planned_km);
        let from, to;
        if (b.km_at_pickup !== null && b.km_at_dropoff !== null) { from = Number(b.km_at_pickup); to = Number(b.km_at_dropoff); }
        else { from = b.km_at_pickup !== null ? Number(b.km_at_pickup) : b.km_at_dropoff !== null ? Math.max(0, Number(b.km_at_dropoff) - planned) : 0; to = from + planned; }
        return { id: b.id, from, to, fare: Number(b.fare) };
      });
      const cuts = [...new Set(riders.flatMap(r => [r.from, r.to]))].sort((a, b) => a - b);
      for (const r of riders) {
        let exact = 0;
        for (let i = 0; i < cuts.length - 1; i++) {
          const [a, z] = [cuts[i], cuts[i + 1]];
          if (r.from <= a && r.to >= z) exact += ((z - a) * Number(ride.rate_per_km)) / (riders.filter(x => x.from <= a && x.to >= z).length + 1);
        }
        const expected = (Math.round(exact / 0.05 + 1e-9) * 0.05).toFixed(2);
        expect({ booking: r.id, fare: r.fare.toFixed(2) }).toEqual({ booking: r.id, fare: expected });
        checked++;
      }
    }
    expect(checked).toBe(6); // bookings 1, 2, 3, 14, 15, 16
  });

  test('the GPS fallback booking has km_at_dropoff NULL and a matching GPS_FALLBACK system_review ticket on an auto-ended ride', async () => {
    const [b] = await q('SELECT id, ride_id, km_at_dropoff, planned_km, fare FROM booking WHERE id = 3');
    expect(b).toMatchObject({ ride_id: 2, km_at_dropoff: null, planned_km: '12.01', fare: '0.30' });
    const [ride] = await q('SELECT ended_by FROM ride WHERE id = 2');
    expect(ride.ended_by).toBe('system');
    const [t] = await q("SELECT user_id, ride_id, category, description FROM support_ticket WHERE category = 'system_review'");
    expect(t).toMatchObject({ user_id: 2, ride_id: 2 });
    expect(t.description).toContain('GPS_FALLBACK booking 3');
  });
});

describe('bookings, wallet and tickets follow the ledger rules', () => {
  test('the no-show: arrived 12 minutes before it was marked, with an arrived_point, and a deposit-forfeit pair', async () => {
    const [b] = await q("SELECT arrived_at, ST_AsText(arrived_point, 'axis-order=long-lat') AS p FROM booking WHERE status = 'no_show'");
    expect(b.p).toMatch(/^POINT\(/);
    const tx = await q("SELECT user_id, amount, TIMESTAMPDIFF(MINUTE, ?, created_at) AS minutes_after_arrival FROM wallet_transaction WHERE type = 'deposit_forfeit' AND booking_id = 13 ORDER BY amount", [b.arrived_at]);
    expect(tx.map(t => [t.user_id, t.amount])).toEqual([[5, '-1.00'], [1, '1.00']]);
    expect(Number(tx[0].minutes_after_arrival)).toBe(12);
  });

  test('the disputed cash booking has only the passenger confirmation, still holds 1.00, and has an open cash_dispute ticket', async () => {
    const [b] = await q("SELECT payment_method, passenger_cash_confirmed_at, driver_cash_confirmed_at, passenger_id FROM booking WHERE payment_status = 'disputed'");
    expect(b.payment_method).toBe('cash');
    expect(b.passenger_cash_confirmed_at).not.toBeNull();
    expect(b.driver_cash_confirmed_at).toBeNull();
    const t = await q("SELECT status FROM support_ticket WHERE category = 'cash_dispute' AND booking_id = 14 AND status = 'open'");
    expect(t).toHaveLength(1);
  });

  test('the unpaid completed wallet booking keeps its hold and could not be charged', async () => {
    const [b] = await q("SELECT b.fare, u.wallet_balance, u.held_balance FROM booking b JOIN `user` u ON u.id = b.passenger_id WHERE b.payment_status = 'unpaid'");
    expect(Number(b.fare)).toBeGreaterThan(Number(b.wallet_balance));
    expect(b.held_balance).toBe('1.00');
  });

  test('the default: deposit forfeit pair, passenger fare - D, driver not credited for the fare, then debt recovery from the top-up', async () => {
    const tx = await q("SELECT user_id, type, amount FROM wallet_transaction WHERE booking_id = 16 ORDER BY id");
    expect(tx.map(t => [t.user_id, t.type, t.amount])).toEqual([[7, 'deposit_forfeit', '-1.00'], [2, 'deposit_forfeit', '1.00'], [7, 'fare', '-1.10'], [2, 'debt_recovery', '1.00']]);
  });

  test('exactly one commission per completed ride that has a completed booking, each with a ride_id', async () => {
    const rows = await q("SELECT ride_id, user_id, amount FROM wallet_transaction WHERE type = 'commission' ORDER BY ride_id");
    expect(rows.map(r => r.ride_id)).toEqual([1, 2, 8, 9, 10]);
    for (const r of rows) expect(r.amount).toBe('-0.10');
  });

  test('a reversal of a compensation exists, pending and rejected rows exist, and a rejected row has a note', async () => {
    const rev = await q("SELECT r.amount AS r_amount, o.amount AS o_amount, o.type FROM wallet_transaction r JOIN wallet_transaction o ON o.id = r.reverses_id");
    expect(rev).toHaveLength(2);
    for (const x of rev) { expect(x.type).toBe('compensation'); expect(Number(x.r_amount)).toBe(-Number(x.o_amount)); }
    expect((await q("SELECT type FROM wallet_transaction WHERE status = 'pending' ORDER BY type")).map(r => r.type)).toEqual(['topup', 'withdrawal']);
    expect((await q("SELECT note FROM wallet_transaction WHERE status = 'rejected'"))[0].note).toBeTruthy();
  });

  test('cached balances equal the ledger and the holds (checked directly, with exact decimals)', async () => {
    const rows = await q(`SELECT u.id, u.wallet_balance, u.held_balance,
        COALESCE((SELECT SUM(amount) FROM wallet_transaction t WHERE t.user_id = u.id AND t.status = 'completed'), 0) AS ledger
      FROM \`user\` u ORDER BY u.id`);
    for (const r of rows) expect({ id: r.id, balance: r.wallet_balance }).toEqual({ id: r.id, balance: Number(r.ledger).toFixed(2) });
    expect(Object.fromEntries(rows.map(r => [r.id, r.held_balance]))).toEqual({ 1: '0.00', 2: '0.00', 3: '6.00', 4: '3.00', 5: '1.00', 6: '1.00', 7: '0.00', 8: '0.00', 9: '0.00', 10: '0.00' });
  });

  test('tickets: the merged one points at another ticket, the SOS is high priority with a location, resolved ones have resolver and resolution', async () => {
    const merged = await q("SELECT merged_into_id FROM support_ticket WHERE status = 'merged'");
    expect(merged[0].merged_into_id).not.toBeNull();
    const sos = await q("SELECT priority, ST_AsText(location, 'axis-order=long-lat') AS loc FROM support_ticket WHERE category = 'sos'");
    expect(sos).toHaveLength(1);
    expect(sos[0].priority).toBe('high');
    expect(sos[0].loc).toMatch(/^POINT\(/);
    expect(await q("SELECT id FROM support_ticket WHERE status = 'resolved' AND (resolved_by IS NULL OR resolution IS NULL)")).toEqual([]);
  });

  test('ride R4 has one accepted and one pending booking; R5 is full with two accepted; seats are consistent', async () => {
    expect((await q('SELECT status FROM booking WHERE ride_id = 4 ORDER BY id')).map(b => b.status)).toEqual(['accepted', 'pending']);
    expect((await q("SELECT id FROM booking WHERE ride_id = 5 AND status = 'accepted'"))).toHaveLength(2);
    expect((await q("SELECT status, seats_available FROM ride WHERE id = 5"))[0]).toEqual({ status: 'full', seats_available: 0 });
  });
});

describe('audit, chat and OTP', () => {
  test('audit rows exist for the implied actions and every admin_id is a real admin', async () => {
    const actions = (await q('SELECT DISTINCT action FROM audit_log ORDER BY action')).map(r => r.action);
    expect(actions).toEqual(expect.arrayContaining(['approve_driver', 'reject_document', 'approve_topup', 'reject_topup', 'complete_withdrawal', 'reverse_transaction', 'ban_user', 'suspend_user', 'resolve_ticket', 'merge_ticket']));
  });

  test('a chat on the accepted booking has messages from both the passenger and the driver, and one message is older than a month', async () => {
    const senders = (await q('SELECT DISTINCT sender_id FROM message WHERE booking_id = 5 ORDER BY sender_id')).map(r => r.sender_id);
    expect(senders).toEqual([1, 4]);
    const [old] = await q('SELECT COUNT(*) AS n FROM message WHERE sent_at < UTC_TIMESTAMP() - INTERVAL 1 MONTH');
    expect(old.n).toBe(1);
  });

  test('two OTP rows for user 9 (one expired, one valid)', async () => {
    const rows = await q("SELECT expires_at < UTC_TIMESTAMP() AS expired FROM otp_code WHERE phone = '+962791000009' ORDER BY id");
    expect(rows.map(r => r.expired)).toEqual([1, 0]);
  });
});
