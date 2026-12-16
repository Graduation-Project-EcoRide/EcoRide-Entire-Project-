// Phase 2: schema.sql builds exactly the 12 tables of "Schema diagram.md", with the agreed keys, enums, CHECKs and indexes.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const mysql = require('mysql2');
const { pool, TEST_DB } = require('./helpers/db');
const { parseChecks } = require('../scripts/run-checks');

const BACKEND = path.resolve(__dirname, '..');
const DB_DIR = path.resolve(BACKEND, '..', 'DataBase');
const raw = mysql.raw;

// ---------- helpers ----------
let counter = 0;
const n = () => ++counter;
const H = 'x'.repeat(60);
const T0 = '2026-01-01 10:00:00';
const T1 = '2026-01-01 11:00:00';
const pt = (lng, lat) => raw(`ST_GeomFromText('POINT(${lng} ${lat})', 4326, 'axis-order=long-lat')`);
const line = raw("ST_GeomFromText('LINESTRING(35.90 31.95, 35.95 31.97)', 4326, 'axis-order=long-lat')");

async function withRollback(fn) {
  const c = await pool.getConnection();
  try {
    await c.query("SET time_zone = '+00:00'");
    await c.beginTransaction();
    return await fn(c);
  } finally {
    await c.rollback();
    c.release();
  }
}
async function ins(c, table, row) {
  const [r] = await c.query('INSERT INTO ?? SET ?', [table, row]);
  return r.insertId;
}

const base = {
  admin: () => ({ full_name: 'Adm', username: 'adm' + n(), password_hash: H, role: 'support' }),
  user: () => ({ full_name: 'User', phone: '+96279' + String(5000000 + n()).slice(-7), password_hash: H }),
  driver: uid => ({ user_id: uid, plate_number: 'P' + n(), vehicle_model: 'Leaf', vehicle_color: 'white', vehicle_type: 'electric', seat_capacity: 4 }),
  doc: did => ({ driver_id: did, type: 'driving_licence', file_path: 'docs/a.jpg', expiry_date: '2030-01-01' }),
  ride: did => ({ driver_id: did, start_address: 's', start_point: pt(35.9, 31.95), end_address: 'e', end_point: pt(35.95, 31.97), route: line, departure_at: T1, est_duration_min: 20, rate_per_km: '0.040', vehicle_type: 'electric', seats_total: 3, seats_available: 3 }),
  booking: (rid, pid) => ({ ride_id: rid, passenger_id: pid, pickup_address: 'p', pickup_point: pt(35.91, 31.951), dropoff_address: 'd', dropoff_point: pt(35.94, 31.969), planned_km: '5.00', payment_method: 'cash' }),
  done: () => ({ status: 'completed', accepted_at: T0, completed_at: T1, fare: '1.00', payment_status: 'paid' }),
  wt: uid => ({ user_id: uid, type: 'compensation', amount: '1.00', status: 'completed' }),
  topup: uid => ({ user_id: uid, type: 'topup', amount: '10.00', status: 'pending', cliq_reference: 'CQ' + n(), cliq_transfer_at: T0, proof_path: 'proof/a.png' }),
  withdrawal: uid => ({ user_id: uid, type: 'withdrawal', amount: '-10.00', status: 'pending', payout_name: 'Name', payout_alias: 'alias' }),
  ticket: uid => ({ user_id: uid, category: 'payment_issue', description: 'text' }),
};

// A small valid graph: admin, passenger, driver (with profile), ride, pending booking.
async function ctx(c) {
  const admin = await ins(c, 'admin', base.admin());
  const pass = await ins(c, 'user', base.user());
  const drv = await ins(c, 'user', base.user());
  await ins(c, 'driver_profile', base.driver(drv));
  const ride = await ins(c, 'ride', base.ride(drv));
  const booking = await ins(c, 'booking', base.booking(ride, pass));
  return { admin, pass, drv, ride, booking };
}

const FK_FAILS = 'foreign key'; // MySQL 8.0.46 reports a missing parent row as error 1216, MySQL 8.4 as 1452: accept either
const rejects = (promise, errno, name) => errno === FK_FAILS ? promise.then(() => { throw new Error('expected a foreign key failure, but the statement succeeded'); }, e => expect([1216, 1452]).toContain(e.errno)) : name === null ? expect(promise).rejects.toMatchObject({ errno }) :
  expect(promise).rejects.toMatchObject({ errno, sqlMessage: expect.stringContaining(name) });

// ---------- structure ----------
function parseDiagram() {
  const text = fs.readFileSync(path.join(DB_DIR, 'Schema diagram.md'), 'utf8');
  const tables = {};
  let cur = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const l = rawLine.trim();
    let m = l.match(/^(\w+) \{$/);
    if (m) { cur = tables[m[1]] = []; continue; }
    if (l === '}') { cur = null; continue; }
    if (cur && l) { const [type, name] = l.split(/\s+/); cur.push({ type, name }); }
  }
  return tables;
}

const EXPECTED_ENUMS = {
  'admin.role': ['super_admin', 'support', 'finance', 'verification'],
  'user.status': ['inactive', 'active', 'suspended', 'banned', 'deleted'],
  'user.last_mode': ['passenger', 'driver'],
  'otp_code.purpose': ['register', 'password_reset', 'phone_change', 'account_deletion', 'login_unlock'],
  'driver_profile.driver_status': ['pending', 'approved', 'rejected', 'suspended'],
  'driver_profile.vehicle_type': ['electric', 'hybrid'],
  'driver_document.type': ['driving_licence', 'vehicle_licence', 'insurance'],
  'driver_document.status': ['pending', 'approved', 'rejected'],
  'ride.vehicle_type': ['electric', 'hybrid'],
  'ride.status': ['available', 'full', 'in_progress', 'completed', 'cancelled', 'expired'],
  'ride.ended_by': ['driver', 'system'],
  'ride.cancelled_by': ['driver', 'support', 'system'],
  'booking.payment_method': ['wallet', 'cash'],
  'booking.status': ['pending', 'accepted', 'rejected', 'expired', 'cancelled', 'on_board', 'no_show', 'completed'],
  'booking.cancelled_by': ['passenger', 'driver', 'support', 'system'],
  'booking.payment_status': ['unpaid', 'paid', 'disputed', 'defaulted'],
  'wallet_transaction.type': ['topup', 'withdrawal', 'fare', 'deposit_forfeit', 'compensation', 'commission', 'debt_recovery', 'reversal'],
  'wallet_transaction.status': ['pending', 'completed', 'rejected'],
  'support_ticket.category': ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem', 'sos', 'system_review'],
  'support_ticket.priority': ['normal', 'high'],
  'support_ticket.status': ['open', 'on_hold', 'escalated', 'resolved', 'merged'],
};
const HELPERS = { booking: ['live_ride_passenger'], wallet_transaction: ['commission_ride_id', 'live_cliq_reference'] }; // O4 + O14
const SQL_TYPE = { INT: 'int', VARCHAR: 'varchar', CHAR: 'char', DECIMAL: 'decimal', TINYINT: 'tinyint', SMALLINT: 'smallint', BIGINT: 'bigint', DATE: 'date', DATETIME: 'datetime', ENUM: 'enum', JSON: 'json', POINT: 'point', LINESTRING: 'linestring', BOOLEAN: 'tinyint', TEXT: 'text' };

describe('structure matches the diagram', () => {
  const diagram = parseDiagram();

  test('the diagram has the 12 tables', () => {
    expect(Object.keys(diagram).sort()).toEqual(['admin', 'audit_log', 'booking', 'driver_document', 'driver_profile', 'message', 'otp_code', 'ride', 'setting', 'support_ticket', 'user', 'wallet_transaction'].sort());
  });

  test('database tables equal the diagram tables', async () => {
    const [rows] = await pool.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = "BASE TABLE"', [TEST_DB]);
    expect(rows.map(r => r.t).sort()).toEqual(Object.keys(diagram).sort());
  });

  test('every table is InnoDB', async () => {
    const [rows] = await pool.query('SELECT DISTINCT engine AS e FROM information_schema.tables WHERE table_schema = ?', [TEST_DB]);
    expect(rows.map(r => r.e)).toEqual(['InnoDB']);
  });

  test('column names, in order, equal the diagram plus the O4 and O14 helper columns', async () => {
    for (const [table, cols] of Object.entries(diagram)) {
      const [rows] = await pool.query('SELECT column_name AS c FROM information_schema.columns WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position', [TEST_DB, table]);
      expect({ table, cols: rows.map(r => r.c) }).toEqual({ table, cols: [...cols.map(c => c.name), ...(HELPERS[table] || [])] });
    }
  });

  test('column data types (and VARCHAR/CHAR lengths) match the diagram', async () => {
    for (const [table, cols] of Object.entries(diagram)) {
      const [rows] = await pool.query('SELECT column_name AS c, data_type AS d, character_maximum_length AS len FROM information_schema.columns WHERE table_schema = ? AND table_name = ?', [TEST_DB, table]);
      const byName = Object.fromEntries(rows.map(r => [r.c, r]));
      for (const col of cols) {
        const m = col.type.match(/^(\w+)(?:\((\d+)\))?$/);
        const db = byName[col.name];
        expect({ table, col: col.name, type: db.d }).toEqual({ table, col: col.name, type: SQL_TYPE[m[1]] });
        if (m[2] && ['VARCHAR', 'CHAR'].includes(m[1])) expect({ table, col: col.name, len: Number(db.len) }).toEqual({ table, col: col.name, len: Number(m[2]) });
      }
    }
  });

  test('every enum has the values from the roadmap, in order', async () => {
    const [rows] = await pool.query("SELECT table_name AS t, column_name AS c, column_type AS ct FROM information_schema.columns WHERE table_schema = ? AND data_type = 'enum'", [TEST_DB]);
    const actual = {};
    for (const r of rows) actual[`${r.t}.${r.c}`] = [...r.ct.matchAll(/'([^']+)'/g)].map(m => m[1]);
    expect(actual).toEqual(EXPECTED_ENUMS);
  });

  test('spatial columns are SRID 4326', async () => {
    const [rows] = await pool.query("SELECT table_name AS t, column_name AS c, srs_id AS s FROM information_schema.columns WHERE table_schema = ? AND data_type IN ('point','linestring')", [TEST_DB]);
    expect(rows.length).toBe(7); // ride 3, booking 3, support_ticket 1
    for (const r of rows) expect({ ...r, s: Number(r.s) }).toEqual({ ...r, s: 4326 });
  });

  test('helper columns are STORED generated', async () => {
    const [rows] = await pool.query("SELECT table_name AS t, column_name AS c, extra AS e FROM information_schema.columns WHERE table_schema = ? AND column_name IN ('live_ride_passenger','commission_ride_id','live_cliq_reference')", [TEST_DB]);
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.e).toMatch(/STORED GENERATED/);
  });

  test('named indexes and foreign keys exist', async () => {
    const [idx] = await pool.query('SELECT DISTINCT index_name AS n FROM information_schema.statistics WHERE table_schema = ?', [TEST_DB]);
    const names = idx.map(r => r.n);
    for (const i of ['uq_admin_username', 'uq_user_phone', 'idx_otp_phone', 'uq_driver_plate', 'idx_doc_driver', 'idx_doc_queue', 'idx_ride_driver', 'idx_ride_search', 'sp_ride_route', 'sp_ride_start', 'sp_ride_end', 'idx_booking_ride', 'idx_booking_passenger', 'uq_booking_live', 'idx_message_booking', 'idx_message_sent', 'uq_wt_live_cliq_reference', 'uq_wt_reverses', 'uq_wt_commission_ride', 'idx_wt_user', 'idx_wt_booking', 'idx_wt_ride', 'idx_wt_queue', 'idx_ticket_user', 'idx_ticket_queue', 'idx_audit_admin', 'idx_audit_target']) {
      expect(names).toContain(i);
    }
    const [fks] = await pool.query("SELECT constraint_name AS n FROM information_schema.table_constraints WHERE table_schema = ? AND constraint_type = 'FOREIGN KEY'", [TEST_DB]);
    expect(fks.map(r => r.n).sort()).toEqual(['fk_audit_admin', 'fk_booking_passenger', 'fk_booking_ride', 'fk_doc_driver', 'fk_doc_reviewer', 'fk_driver_user', 'fk_message_booking', 'fk_message_sender', 'fk_ride_driver', 'fk_ticket_booking', 'fk_ticket_merged', 'fk_ticket_resolver', 'fk_ticket_ride', 'fk_ticket_user', 'fk_wt_booking', 'fk_wt_processor', 'fk_wt_reverses', 'fk_wt_ride', 'fk_wt_user']);
  });

  test('all CHECK constraints from the roadmap exist and are enforced', async () => {
    const [rows] = await pool.query("SELECT cc.constraint_name AS n, tc.enforced AS e FROM information_schema.check_constraints cc JOIN information_schema.table_constraints tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name WHERE cc.constraint_schema = ? AND tc.constraint_type = 'CHECK'", [TEST_DB]);
    expect(rows).toHaveLength(44);
    for (const r of rows) expect(r.e).toBe('YES');
  });

  test('the 8 setting rows are seeded by schema.sql with the owner values', async () => {
    const [rows] = await pool.query('SELECT setting_key AS k, setting_value AS v FROM setting ORDER BY setting_key');
    expect(Object.fromEntries(rows.map(r => [r.k, r.v]))).toEqual({
      rate_per_km_electric: '0.040', rate_per_km_hybrid: '0.050', ef_petrol: '0.170', ef_hybrid: '0.110', ef_electric: '0.080',
      commission_per_ride: '0.10', driver_min_balance: '5.00', match_radius_km: '1',
    });
  });
});

// ---------- constraints: each CHECK/UNIQUE has a breaking row and a valid row ----------
// [label, table, rowBuilder(ctx, c) -> row, errno, constraint name]
const BAD = [
  // user
  ['user: negative held_balance', 'user', () => ({ ...base.user(), held_balance: '-0.01' }), 3819, 'chk_user_held'],
  ['user: active without full_name', 'user', () => ({ ...base.user(), status: 'active', full_name: null }), 3819, 'chk_user_identity'],
  ['user: active without phone', 'user', () => ({ ...base.user(), status: 'active', phone: null }), 3819, 'chk_user_identity'],
  ['user: deleted but still has full_name', 'user', () => ({ ...base.user(), status: 'deleted', phone: null }), 3819, 'chk_user_deleted'],
  ['user: deleted but still has photo_path', 'user', () => ({ ...base.user(), status: 'deleted', full_name: null, phone: null, photo_path: 'a.jpg' }), 3819, 'chk_user_deleted'],
  ['user: phone 0791234567 (no +962)', 'user', () => ({ ...base.user(), phone: '0791234567' }), 3819, 'chk_user_phone'],
  ['user: phone +962601234567 (not a mobile prefix)', 'user', () => ({ ...base.user(), phone: '+962601234567' }), 3819, 'chk_user_phone'],
  ['user: phone with 8 digits after the prefix', 'user', () => ({ ...base.user(), phone: '+9627912345678' }), 3819, 'chk_user_phone'],
  ['user: duplicate phone', 'user', async (x, c) => { const u = base.user(); await ins(c, 'user', u); return { ...base.user(), phone: u.phone }; }, 1062, 'uq_user_phone'],
  // admin
  ['admin: duplicate username', 'admin', async (x, c) => { const a = base.admin(); await ins(c, 'admin', a); return { ...base.admin(), username: a.username }; }, 1062, 'uq_admin_username'],
  // otp
  ['otp: attempts 6', 'otp_code', () => ({ phone: '+962791234567', purpose: 'register', code_hash: H, attempts: 6, expires_at: T1, created_at: T0 }), 3819, 'chk_otp_attempts'],
  ['otp: expires_at before created_at', 'otp_code', () => ({ phone: '+962791234567', purpose: 'register', code_hash: H, expires_at: T0, created_at: T1 }), 3819, 'chk_otp_expiry'],
  // driver_profile
  ['driver: seat_capacity 1', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), seat_capacity: 1 }), 3819, 'chk_driver_seats'],
  ['driver: approved without reverification_date', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), driver_status: 'approved' }), 3819, 'chk_driver_reverification'],
  ['driver: duplicate plate', 'driver_profile', async (x, c) => { const d = base.driver(await ins(c, 'user', base.user())); await ins(c, 'driver_profile', d); return { ...base.driver(await ins(c, 'user', base.user())), plate_number: d.plate_number }; }, 1062, 'uq_driver_plate'],
  ['driver: pending_vehicle missing a key', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'A', vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'electric' }) }), 3819, 'chk_driver_pending_vehicle'],
  ['driver: pending_vehicle seat_capacity is a string', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'A', vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'electric', seat_capacity: '4' }) }), 3819, 'chk_driver_pending_vehicle'],
  ['driver: pending_vehicle bad vehicle_type', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'A', vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'petrol', seat_capacity: 4 }) }), 3819, 'chk_driver_pending_vehicle'],
  ['driver: pending_vehicle extra property', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'A', vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'electric', seat_capacity: 4, extra: 1 }) }), 3819, 'chk_driver_pending_vehicle'],
  ['driver: pending_vehicle seat_capacity 1', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'A', vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'electric', seat_capacity: 1 }) }), 3819, 'chk_driver_pending_vehicle'],
  // driver_document
  ['document: insurance with an expiry_date', 'driver_document', x => ({ ...base.doc(x.drv), type: 'insurance' }), 3819, 'chk_doc_expiry'],
  ['document: licence without an expiry_date', 'driver_document', x => ({ ...base.doc(x.drv), expiry_date: null }), 3819, 'chk_doc_expiry'],
  ['document: approved without reviewed_by', 'driver_document', x => ({ ...base.doc(x.drv), status: 'approved' }), 3819, 'chk_doc_reviewed'],
  ['document: rejected without reject_reason', 'driver_document', x => ({ ...base.doc(x.drv), status: 'rejected', reviewed_by: x.admin }), 3819, 'chk_doc_reject'],
  // ride
  ['ride: seats_total 0', 'ride', x => ({ ...base.ride(x.drv), seats_total: 0, seats_available: 0 }), 3819, 'chk_ride_seats_total'],
  ['ride: seats_available above seats_total', 'ride', x => ({ ...base.ride(x.drv), seats_available: 4 }), 3819, 'chk_ride_seats_avail'],
  ['ride: rate_per_km 0', 'ride', x => ({ ...base.ride(x.drv), rate_per_km: '0.000' }), 3819, 'chk_ride_positive'],
  ['ride: est_duration_min 0', 'ride', x => ({ ...base.ride(x.drv), est_duration_min: 0 }), 3819, 'chk_ride_positive'],
  ['ride: cancelled without cancelled_by/cancelled_at', 'ride', x => ({ ...base.ride(x.drv), status: 'cancelled' }), 3819, 'chk_ride_cancel'],
  ['ride: cancelled_by set but status is not cancelled', 'ride', x => ({ ...base.ride(x.drv), cancelled_by: 'driver', cancelled_at: T1 }), 3819, 'chk_ride_cancel'],
  ['ride: ended_at without ended_by', 'ride', x => ({ ...base.ride(x.drv), started_at: T0, ended_at: T1 }), 3819, 'chk_ride_end'],
  ['ride: ended without started_at', 'ride', x => ({ ...base.ride(x.drv), ended_at: T1, ended_by: 'driver' }), 3819, 'chk_ride_end'],
  ['ride: ended before started', 'ride', x => ({ ...base.ride(x.drv), started_at: T1, ended_at: T0, ended_by: 'driver' }), 3819, 'chk_ride_end'],
  ['ride: completed without ended_at/actual_km', 'ride', x => ({ ...base.ride(x.drv), status: 'completed' }), 3819, 'chk_ride_completed'],
  ['ride: completed without actual_km', 'ride', x => ({ ...base.ride(x.drv), status: 'completed', started_at: T0, ended_at: T1, ended_by: 'driver' }), 3819, 'chk_ride_completed'],
  ['ride: stops is an object, not an array', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify({ seq: 1 }) }), 3819, 'chk_ride_stops'],
  ['ride: a stop is missing lat', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify([{ seq: 1, address: 'a', lng: 35.9 }]) }), 3819, 'chk_ride_stops'],
  ['ride: a stop has lng as a string', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify([{ seq: 1, address: 'a', lng: '35.9', lat: 31.9 }]) }), 3819, 'chk_ride_stops'],
  ['ride: a stop has seq 0', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify([{ seq: 0, address: 'a', lng: 35.9, lat: 31.9 }]) }), 3819, 'chk_ride_stops'],
  ['ride: a stop has an extra property', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify([{ seq: 1, address: 'a', lng: 35.9, lat: 31.9, x: 1 }]) }), 3819, 'chk_ride_stops'],
  // booking
  ['booking: rating_for_driver 6', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), rating_for_driver: 6 }), 3819, 'chk_booking_rating_driver'],
  ['booking: rating_for_driver 0', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), rating_for_driver: 0 }), 3819, 'chk_booking_rating_driver'],
  ['booking: rating_for_passenger 6', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), rating_for_passenger: 6 }), 3819, 'chk_booking_rating_passenger'],
  ['booking: rating on a booking that is not completed', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), rating_for_driver: 5 }), 3819, 'chk_booking_rating_state'],
  ['booking: planned_km 0', 'booking', x => ({ ...base.booking(x.ride, x.pass), planned_km: '0.00' }), 3819, 'chk_booking_km'],
  ['booking: km_at_dropoff below km_at_pickup', 'booking', x => ({ ...base.booking(x.ride, x.pass), km_at_pickup: '5.00', km_at_dropoff: '4.00' }), 3819, 'chk_booking_km'],
  ['booking: negative fare', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), fare: '-1.00' }), 3819, 'chk_booking_fare'],
  ['booking: payment_status on a booking that is not completed', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), payment_status: 'paid' }), 3819, 'chk_booking_payment'],
  ['booking: completed without payment_status', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), payment_status: null }), 3819, 'chk_booking_payment'],
  ['booking: completed without fare', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), fare: null }), 3819, 'chk_booking_completed'],
  ['booking: completed without completed_at', 'booking', x => ({ ...base.booking(x.ride, x.pass), ...base.done(), completed_at: null }), 3819, 'chk_booking_completed'],
  ['booking: accepted without accepted_at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'accepted' }), 3819, 'chk_booking_accepted'],
  ['booking: on_board without accepted_at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'on_board' }), 3819, 'chk_booking_accepted'],
  ['booking: no_show without accepted_at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'no_show' }), 3819, 'chk_booking_accepted'],
  ['booking: cancelled without cancelled_by/cancelled_at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'cancelled' }), 3819, 'chk_booking_cancel'],
  ['booking: cancelled_by set but status is pending', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), cancelled_by: 'driver', cancelled_at: T1 }), 3819, 'chk_booking_cancel'],
  ['booking: wallet booking with a cash confirmation', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), payment_method: 'wallet', passenger_cash_confirmed_at: T1 }), 3819, 'chk_booking_cash'],
  ['booking: second live booking, same passenger and ride', 'booking', x => base.booking(x.ride, x.pass), 1062, 'uq_booking_live'],
  // message
  ['message: empty body', 'message', x => ({ booking_id: x.booking, sender_id: x.pass, body: '' }), 3819, 'chk_message_body'],
  // wallet_transaction
  ['wallet: amount 0', 'wallet_transaction', x => ({ ...base.wt(x.pass), amount: '0.00' }), 3819, 'chk_wt_nonzero'],
  ['wallet: negative topup', 'wallet_transaction', x => ({ ...base.topup(x.pass), amount: '-1.00' }), 3819, 'chk_wt_topup'],
  ['wallet: topup without proof_path', 'wallet_transaction', x => ({ ...base.topup(x.pass), proof_path: null }), 3819, 'chk_wt_topup'],
  ['wallet: topup without cliq_reference', 'wallet_transaction', x => ({ ...base.topup(x.pass), cliq_reference: null }), 3819, 'chk_wt_topup'],
  ['wallet: topup without cliq_transfer_at', 'wallet_transaction', x => ({ ...base.topup(x.pass), cliq_transfer_at: null }), 3819, 'chk_wt_topup'],
  ['wallet: positive withdrawal', 'wallet_transaction', x => ({ ...base.withdrawal(x.pass), amount: '10.00' }), 3819, 'chk_wt_withdrawal'],
  ['wallet: withdrawal without payout_alias', 'wallet_transaction', x => ({ ...base.withdrawal(x.pass), payout_alias: null }), 3819, 'chk_wt_withdrawal'],
  ['wallet: withdrawal without payout_name', 'wallet_transaction', x => ({ ...base.withdrawal(x.pass), payout_name: null }), 3819, 'chk_wt_withdrawal'],
  ['wallet: commission with a positive amount', 'wallet_transaction', x => ({ user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '0.10', status: 'completed' }), 3819, 'chk_wt_commission'],
  ['wallet: commission without ride_id', 'wallet_transaction', x => ({ user_id: x.drv, type: 'commission', amount: '-0.10', status: 'completed' }), 3819, 'chk_wt_commission'],
  ['wallet: reversal without reverses_id', 'wallet_transaction', x => ({ ...base.wt(x.pass), type: 'reversal' }), 3819, 'chk_wt_reversal'],
  ['wallet: reverses_id on a non-reversal', 'wallet_transaction', async (x, c) => ({ ...base.wt(x.pass), reverses_id: await ins(c, 'wallet_transaction', base.wt(x.pass)) }), 3819, 'chk_wt_reversal'],
  ['wallet: pending fare', 'wallet_transaction', x => ({ ...base.wt(x.pass), type: 'fare', status: 'pending' }), 3819, 'chk_wt_pending'],
  ['wallet: completed topup without processed_by', 'wallet_transaction', x => ({ ...base.topup(x.pass), status: 'completed' }), 3819, 'chk_wt_processed'],
  ['wallet: completed withdrawal without processed_by', 'wallet_transaction', x => ({ ...base.withdrawal(x.pass), status: 'completed' }), 3819, 'chk_wt_processed'],
  ['wallet: rejected without note', 'wallet_transaction', x => ({ ...base.topup(x.pass), status: 'rejected', processed_by: x.admin }), 3819, 'chk_wt_rejected'],
  ['wallet: duplicate cliq_reference (pending)', 'wallet_transaction', async (x, c) => { const t = base.topup(x.pass); await ins(c, 'wallet_transaction', t); return { ...base.topup(x.pass), cliq_reference: t.cliq_reference }; }, 1062, 'uq_wt_live_cliq_reference'],
  ['wallet: a completed top-up\'s cliq_reference cannot be reused (O14)', 'wallet_transaction', async (x, c) => { const t = { ...base.topup(x.pass), status: 'completed', processed_by: x.admin }; await ins(c, 'wallet_transaction', t); return { ...base.topup(x.pass), cliq_reference: t.cliq_reference }; }, 1062, 'uq_wt_live_cliq_reference'],
  ['wallet: second reversal of the same row', 'wallet_transaction', async (x, c) => { const o = await ins(c, 'wallet_transaction', base.wt(x.pass)); await ins(c, 'wallet_transaction', { user_id: x.pass, type: 'reversal', amount: '-1.00', status: 'completed', reverses_id: o }); return { user_id: x.pass, type: 'reversal', amount: '-1.00', status: 'completed', reverses_id: o }; }, 1062, 'uq_wt_reverses'],
  ['wallet: second commission for the same ride', 'wallet_transaction', async (x, c) => { await ins(c, 'wallet_transaction', { user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '-0.10', status: 'completed' }); return { user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '-0.10', status: 'completed' }; }, 1062, 'uq_wt_commission_ride'],
  // support_ticket
  ['ticket: merged without merged_into_id', 'support_ticket', x => ({ ...base.ticket(x.pass), status: 'merged' }), 3819, 'chk_ticket_merged'],
  ['ticket: merged_into_id on an open ticket', 'support_ticket', async (x, c) => ({ ...base.ticket(x.pass), merged_into_id: await ins(c, 'support_ticket', base.ticket(x.pass)) }), 3819, 'chk_ticket_merged'],
  ['ticket: location on a non-sos ticket', 'support_ticket', x => ({ ...base.ticket(x.pass), location: pt(35.9, 31.9) }), 3819, 'chk_ticket_location'],
  ['ticket: sos with normal priority', 'support_ticket', x => ({ ...base.ticket(x.pass), category: 'sos' }), 3819, 'chk_ticket_sos'],
  ['ticket: resolved without resolved_by', 'support_ticket', x => ({ ...base.ticket(x.pass), status: 'resolved', resolution: 'done' }), 3819, 'chk_ticket_resolved'],
  ['ticket: resolved without resolution', 'support_ticket', x => ({ ...base.ticket(x.pass), status: 'resolved', resolved_by: x.admin }), 3819, 'chk_ticket_resolved'],
  // setting
  ['setting: unknown key', 'setting', () => ({ setting_key: 'deposit_amount', setting_value: '1.00' }), 3819, 'chk_setting_key'],
  ['setting: duplicate key', 'setting', () => ({ setting_key: 'ef_petrol', setting_value: '0.2' }), 1062, 'PRIMARY'],
  // foreign keys
  ['fk: ride with an unknown driver', 'ride', () => base.ride(999999999), FK_FAILS, null],
  ['fk: driver_profile for an unknown user', 'driver_profile', () => base.driver(999999999), FK_FAILS, null],
  ['fk: booking with an unknown ride', 'booking', x => base.booking(999999999, x.pass), FK_FAILS, null],
  ['fk: audit_log with an unknown admin', 'audit_log', () => ({ admin_id: 999999999, action: 'x', target_type: 'user' }), FK_FAILS, null],
];

// [label, table, rowBuilder(ctx, c)] : all must succeed
const GOOD = [
  ['user: ordinary row', 'user', () => base.user()],
  ['user: phone +962791234567', 'user', () => ({ ...base.user(), phone: '+962791234567' })],
  ['user: phone +962781234567 and +962771234567 prefixes', 'user', async (x, c) => { await ins(c, 'user', { ...base.user(), phone: '+962781234567' }); return { ...base.user(), phone: '+962771234567' }; }],
  ['user: deleted with name, phone and photo cleared', 'user', () => ({ password_hash: H, status: 'deleted' })],
  ['user: two deleted users (phone NULL is not unique-limited)', 'user', async (x, c) => { await ins(c, 'user', { password_hash: H, status: 'deleted' }); return { password_hash: H, status: 'deleted' }; }],
  ['user: negative wallet_balance (debt) is allowed', 'user', () => ({ ...base.user(), wallet_balance: '-3.50' })],
  ['admin: ordinary row', 'admin', () => base.admin()],
  ['otp: attempts 5, expires after created', 'otp_code', () => ({ phone: '+962791234567', purpose: 'register', code_hash: H, attempts: 5, expires_at: T1, created_at: T0 })],
  ['otp: expires_at equal to created_at (a used code)', 'otp_code', () => ({ phone: '+962791234567', purpose: 'register', code_hash: H, expires_at: T0, created_at: T0 })],
  ['driver: ordinary pending row', 'driver_profile', async (x, c) => base.driver(await ins(c, 'user', base.user()))],
  ['driver: approved with reverification_date', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), driver_status: 'approved', reverification_date: '2027-01-01' })],
  ['driver: valid pending_vehicle', 'driver_profile', async (x, c) => ({ ...base.driver(await ins(c, 'user', base.user())), pending_vehicle: JSON.stringify({ plate_number: 'NEW1', vehicle_model: 'Ioniq', vehicle_color: 'blue', vehicle_type: 'hybrid', seat_capacity: 4 }) })],
  ['document: licence with an expiry', 'driver_document', x => base.doc(x.drv)],
  ['document: insurance without an expiry', 'driver_document', x => ({ ...base.doc(x.drv), type: 'insurance', expiry_date: null })],
  ['document: approved by an admin', 'driver_document', x => ({ ...base.doc(x.drv), status: 'approved', reviewed_by: x.admin })],
  ['document: rejected with a reason', 'driver_document', x => ({ ...base.doc(x.drv), status: 'rejected', reviewed_by: x.admin, reject_reason: 'blurry' })],
  ['ride: ordinary row', 'ride', x => base.ride(x.drv)],
  ['ride: cancelled by the system (driver suspended)', 'ride', x => ({ ...base.ride(x.drv), status: 'cancelled', cancelled_by: 'system', cancel_reason: 'driver_suspended', cancelled_at: T1 })],
  ['ride: full with 0 seats', 'ride', x => ({ ...base.ride(x.drv), status: 'full', seats_available: 0 })],
  ['ride: cancelled with by/at', 'ride', x => ({ ...base.ride(x.drv), status: 'cancelled', cancelled_by: 'driver', cancelled_at: T1 })],
  ['ride: completed with start, end and actual_km', 'ride', x => ({ ...base.ride(x.drv), status: 'completed', started_at: T0, ended_at: T1, ended_by: 'driver', actual_km: '5.20' })],
  ['ride: valid stops', 'ride', x => ({ ...base.ride(x.drv), stops: JSON.stringify([{ seq: 1, address: 'a', lng: 35.91, lat: 31.95 }, { seq: 2, address: 'b', lng: 35.92, lat: 31.96 }]) })],
  ['ride: empty stops array', 'ride', x => ({ ...base.ride(x.drv), stops: '[]' })],
  ['booking: second booking by another passenger', 'booking', async (x, c) => base.booking(x.ride, await ins(c, 'user', base.user()))],
  ['booking: same passenger again after the first is cancelled', 'booking', async (x, c) => { await c.query("UPDATE booking SET status='cancelled', cancelled_by='passenger', cancelled_at=? WHERE id=?", [T1, x.booking]); return base.booking(x.ride, x.pass); }],
  ['booking: same passenger on a different ride', 'booking', async (x, c) => base.booking(await ins(c, 'ride', base.ride(x.drv)), x.pass)],
  ['booking: completed with rating 1 and 5', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), ...base.done(), rating_for_driver: 5, rating_for_passenger: 1 })],
  ['booking: accepted with accepted_at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'accepted', accepted_at: T0 })],
  ['booking: cancelled with by/at', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), status: 'cancelled', cancelled_by: 'system', cancelled_at: T1 })],
  ['booking: cash booking with both confirmations', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), ...base.done(), passenger_cash_confirmed_at: T1, driver_cash_confirmed_at: T1 })],
  ['booking: zero fare, km_at_pickup equal km_at_dropoff', 'booking', async (x, c) => ({ ...base.booking(x.ride, await ins(c, 'user', base.user())), ...base.done(), fare: '0.00', km_at_pickup: '3.00', km_at_dropoff: '3.00' })],
  ['message: 1 char and 1000 chars', 'message', async (x, c) => { await ins(c, 'message', { booking_id: x.booking, sender_id: x.pass, body: 'a' }); return { booking_id: x.booking, sender_id: x.pass, body: 'b'.repeat(1000) }; }],
  ['wallet: pending topup', 'wallet_transaction', x => base.topup(x.pass)],
  ['wallet: completed topup with processed_by', 'wallet_transaction', x => ({ ...base.topup(x.pass), status: 'completed', processed_by: x.admin })],
  ['wallet: pending withdrawal', 'wallet_transaction', x => base.withdrawal(x.pass)],
  ['wallet: rejected withdrawal with a note', 'wallet_transaction', x => ({ ...base.withdrawal(x.pass), status: 'rejected', processed_by: x.admin, note: 'bad alias' })],
  ['wallet: commission', 'wallet_transaction', x => ({ user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '-0.10', status: 'completed' })],
  ['wallet: a rejected top-up\'s cliq_reference can be used again (O14)', 'wallet_transaction', async (x, c) => { const t = { ...base.topup(x.pass), status: 'rejected', processed_by: x.admin, note: 'x' }; await ins(c, 'wallet_transaction', t); return { ...base.topup(x.pass), cliq_reference: t.cliq_reference }; }],
  ['wallet: two transactions without cliq_reference (NULLs allowed)', 'wallet_transaction', async (x, c) => { await ins(c, 'wallet_transaction', base.wt(x.pass)); return base.wt(x.pass); }],
  ['wallet: reversal of a completed row', 'wallet_transaction', async (x, c) => ({ user_id: x.pass, type: 'reversal', amount: '-1.00', status: 'completed', reverses_id: await ins(c, 'wallet_transaction', base.wt(x.pass)) })],
  ['wallet: fare for a booking', 'wallet_transaction', x => ({ user_id: x.pass, booking_id: x.booking, ride_id: x.ride, type: 'fare', amount: '-1.00', status: 'completed' })],
  ['wallet: commission on ride A and ride B', 'wallet_transaction', async (x, c) => { await ins(c, 'wallet_transaction', { user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '-0.10', status: 'completed' }); return { user_id: x.drv, ride_id: await ins(c, 'ride', base.ride(x.drv)), type: 'commission', amount: '-0.10', status: 'completed' }; }],
  ['ticket: ordinary', 'support_ticket', x => base.ticket(x.pass)],
  ['ticket: sos, high priority, with location', 'support_ticket', x => ({ ...base.ticket(x.pass), category: 'sos', priority: 'high', location: pt(35.9, 31.9) })],
  ['ticket: resolved by an admin with a resolution', 'support_ticket', x => ({ ...base.ticket(x.pass), status: 'resolved', resolved_by: x.admin, resolution: 'done' })],
  ['ticket: merged into another ticket', 'support_ticket', async (x, c) => ({ ...base.ticket(x.pass), status: 'merged', merged_into_id: await ins(c, 'support_ticket', base.ticket(x.pass)) })],
  ['audit_log: ordinary', 'audit_log', x => ({ admin_id: x.admin, action: 'ban_user', target_type: 'user', target_id: x.pass, reason: 'test' })],
];

describe('constraints reject bad rows', () => {
  test.each(BAD)('%s', async (label, table, build, errno, name) => {
    await withRollback(async c => {
      const x = await ctx(c);
      const row = await build(x, c);
      await rejects(c.query('INSERT INTO ?? SET ?', [table, row]), errno, name);
    });
  });
});

describe('constraints accept valid rows', () => {
  test.each(GOOD)('%s', async (label, table, build) => {
    await withRollback(async c => {
      const x = await ctx(c);
      const row = await build(x, c);
      const [r] = await c.query('INSERT INTO ?? SET ?', [table, row]);
      expect(r.affectedRows).toBe(1);
    });
  });
});

describe('settings', () => {
  test('a valid value can be updated; a non-number is rejected', async () => {
    await withRollback(async c => {
      const [ok] = await c.query("UPDATE setting SET setting_value = '0.060' WHERE setting_key = 'rate_per_km_electric'");
      expect(ok.affectedRows).toBe(1);
      for (const bad of ['abc', '-1', '1e5', '', '1.', '.5']) {
        await rejects(c.query("UPDATE setting SET setting_value = ? WHERE setting_key = 'ef_petrol'", [bad]), 3819, 'chk_setting_number');
      }
    });
  });
});

describe('spatial index', () => {
  test('MBRIntersects(route, box) can use sp_ride_route', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      for (let i = 0; i < 5; i++) await ins(c, 'ride', base.ride(x.drv));
      const [rows] = await c.query("EXPLAIN SELECT id FROM ride WHERE MBRIntersects(route, ST_GeomFromText('POLYGON((35.8 31.9, 36.0 31.9, 36.0 32.0, 35.8 32.0, 35.8 31.9))', 4326, 'axis-order=long-lat'))");
      expect(rows[0].possible_keys).toContain('sp_ride_route');
    });
  });

  test('geometry round-trips in long-lat order', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      const [rows] = await c.query("SELECT ST_Longitude(start_point) AS lng, ST_Latitude(start_point) AS lat, ST_AsText(start_point, 'axis-order=long-lat') AS wkt FROM ride WHERE id = ?", [x.ride]);
      expect(rows[0].lng).toBeCloseTo(35.9, 6);
      expect(rows[0].lat).toBeCloseTo(31.95, 6);
      expect(rows[0].wkt).toBe('POINT(35.9 31.95)');
    });
  });
});

// ---------- checks.sql ----------
describe('checks.sql', () => {
  const checks = parseChecks(fs.readFileSync(path.join(DB_DIR, 'checks.sql'), 'utf8'));
  const byName = Object.fromEntries(checks.map(c => [c.name, c.sql]));

  test('contains the six named checks', () => {
    expect(checks.map(c => c.name)).toEqual(['ledger_matches_balance', 'holds_match', 'seats_match', 'ride_status_matches_seats', 'commission_charged', 'pending_vehicle_plate_free']);
  });

  test('run-checks.js passes on the empty schema (exit 0)', () => {
    const r = spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'run-checks.js'), 'ecoride_test'], { cwd: BACKEND, encoding: 'utf8' });
    expect(r.stdout).toMatch(/All 6 checks passed/);
    expect(r.status).toBe(0);
  });

  const run = async (c, name) => (await c.query(byName[name]))[0];

  test('ledger_matches_balance flags a balance with no ledger and clears when the ledger matches', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      await c.query("UPDATE `user` SET wallet_balance = 5.00 WHERE id = ?", [x.pass]);
      expect((await run(c, 'ledger_matches_balance')).map(r => r.user_id)).toEqual([x.pass]);
      await ins(c, 'wallet_transaction', { user_id: x.pass, type: 'compensation', amount: '5.00', status: 'completed' });
      expect(await run(c, 'ledger_matches_balance')).toEqual([]);
      await ins(c, 'wallet_transaction', { ...base.topup(x.pass), amount: '7.00' }); // pending topup is not part of the ledger
      expect(await run(c, 'ledger_matches_balance')).toEqual([]);
    });
  });

  test('holds_match flags a live booking with no hold, and counts pending withdrawals', async () => {
    await withRollback(async c => {
      const x = await ctx(c); // passenger has one pending booking
      expect((await run(c, 'holds_match')).map(r => r.user_id)).toEqual([x.pass]);
      await c.query("UPDATE `user` SET held_balance = 1.00 WHERE id = ?", [x.pass]);
      expect(await run(c, 'holds_match')).toEqual([]);
      await ins(c, 'wallet_transaction', base.withdrawal(x.pass)); // 10.00 pending withdrawal
      expect((await run(c, 'holds_match')).map(r => r.user_id)).toEqual([x.pass]);
      await c.query("UPDATE `user` SET held_balance = 11.00 WHERE id = ?", [x.pass]);
      expect(await run(c, 'holds_match')).toEqual([]);
    });
  });

  test('holds_match: a completed booking with unpaid cash still holds 1.00, a paid one does not', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      await c.query("UPDATE booking SET status='cancelled', cancelled_by='passenger', cancelled_at=? WHERE id=?", [T1, x.booking]);
      const p2 = await ins(c, 'user', base.user());
      const b = await ins(c, 'booking', { ...base.booking(x.ride, p2), ...base.done(), payment_status: 'unpaid' });
      expect((await run(c, 'holds_match')).map(r => r.user_id)).toEqual([p2]);
      await c.query("UPDATE booking SET payment_status='paid' WHERE id=?", [b]);
      expect(await run(c, 'holds_match')).toEqual([]);
    });
  });

  test('seats_match flags a ride whose seats do not add up', async () => {
    await withRollback(async c => {
      const x = await ctx(c); // seats_total 3, seats_available 3, one pending booking (holds no seat)
      expect(await run(c, 'seats_match')).toEqual([]);
      await c.query("UPDATE booking SET status='accepted', accepted_at=? WHERE id=?", [T0, x.booking]);
      expect((await run(c, 'seats_match')).map(r => r.ride_id)).toEqual([x.ride]);
      await c.query('UPDATE ride SET seats_available = 2 WHERE id = ?', [x.ride]);
      expect(await run(c, 'seats_match')).toEqual([]);
    });
  });

  test('ride_status_matches_seats flags full with seats and available with none', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      expect(await run(c, 'ride_status_matches_seats')).toEqual([]);
      await c.query("UPDATE ride SET status='full' WHERE id = ?", [x.ride]);
      expect((await run(c, 'ride_status_matches_seats')).map(r => r.ride_id)).toEqual([x.ride]);
      await c.query("UPDATE ride SET status='available', seats_available=0 WHERE id = ?", [x.ride]);
      expect((await run(c, 'ride_status_matches_seats')).map(r => r.ride_id)).toEqual([x.ride]);
    });
  });

  test('commission_charged flags a completed ride with a completed booking and no commission', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      await c.query("UPDATE ride SET status='completed', started_at=?, ended_at=?, ended_by='driver', actual_km=5 WHERE id=?", [T0, T1, x.ride]);
      expect(await run(c, 'commission_charged')).toEqual([]); // no completed booking yet
      await c.query("UPDATE booking SET status='completed', accepted_at=?, completed_at=?, fare=1, payment_status='paid' WHERE id=?", [T0, T1, x.booking]);
      expect((await run(c, 'commission_charged')).map(r => r.ride_id)).toEqual([x.ride]);
      await ins(c, 'wallet_transaction', { user_id: x.drv, ride_id: x.ride, type: 'commission', amount: '-0.10', status: 'completed' });
      expect(await run(c, 'commission_charged')).toEqual([]);
    });
  });

  test('pending_vehicle_plate_free flags a pending plate that another driver owns', async () => {
    await withRollback(async c => {
      const x = await ctx(c);
      const u2 = await ins(c, 'user', base.user());
      await ins(c, 'driver_profile', { ...base.driver(u2), plate_number: 'TAKEN-1' });
      const pv = plate => JSON.stringify({ plate_number: plate, vehicle_model: 'm', vehicle_color: 'c', vehicle_type: 'electric', seat_capacity: 4 });
      await c.query('UPDATE driver_profile SET pending_vehicle = ? WHERE user_id = ?', [pv('FREE-1'), x.drv]);
      expect(await run(c, 'pending_vehicle_plate_free')).toEqual([]);
      await c.query('UPDATE driver_profile SET pending_vehicle = ? WHERE user_id = ?', [pv('TAKEN-1'), x.drv]);
      expect((await run(c, 'pending_vehicle_plate_free')).map(r => r.user_id)).toEqual([x.drv]);
    });
  });
});

afterAll(async () => { await pool.end(); });
