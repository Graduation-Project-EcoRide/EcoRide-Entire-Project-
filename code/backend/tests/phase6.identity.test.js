// Phase 6: identity, OTP, admin, audit and settings data access.
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { mapErrors } = require('../src/db/errors');
const userRepo = require('../src/db/userRepo');
const otpRepo = require('../src/db/otpRepo');
const adminRepo = require('../src/db/adminRepo');
const auditRepo = require('../src/db/auditRepo');
const settingRepo = require('../src/db/settingRepo');

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); });

const H = 'x'.repeat(60);
let n = 0;
const phone = () => '+96279' + String(6000000 + ++n).slice(-7);
const min = m => m * 60 * 1000;

// Runs fn(conn) inside a transaction that is always rolled back, so the seed data is never changed.
async function t(fn) {
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    return await fn(c);
  } finally { await c.rollback(); c.release(); }
}
const version = async (c, table, id) => (await c.query(`SELECT token_version AS v FROM \`${table}\` WHERE id = ?`, [id]))[0][0].v;
const newUser = async (c, over = {}) => {
  const { id } = await userRepo.createInactive(c, { fullName: 'Test User', phone: over.phone || phone(), passwordHash: H });
  if (over.active !== false) await userRepo.activate(c, id);
  return id;
};

describe('userRepo: lookup and registration', () => {
  test('findByPhone and findById return the row, or null', () => t(async c => {
    const layla = await userRepo.findByPhone(c, '+962791000001');
    expect(layla).toMatchObject({ id: 1, full_name: 'Layla Haddad', status: 'active' });
    expect(await userRepo.findById(c, 1)).toEqual(layla);
    expect(await userRepo.findByPhone(c, '+962790000000')).toBeNull();
    expect(await userRepo.findById(c, 999999)).toBeNull();
  }));

  test('createInactive twice on the same phone leaves one row and reuses the id', () => t(async c => {
    const p = phone();
    const a = await userRepo.createInactive(c, { fullName: 'First', phone: p, passwordHash: H });
    const b = await userRepo.createInactive(c, { fullName: 'Second', phone: p, passwordHash: 'y'.repeat(60) });
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    const [rows] = await c.query('SELECT full_name, password_hash, status FROM `user` WHERE phone = ?', [p]);
    expect(rows).toEqual([{ full_name: 'Second', password_hash: 'y'.repeat(60), status: 'inactive' }]);
  }));

  test('a phone owned by an active user gives CONFLICT', () => t(async c => {
    await expect(userRepo.createInactive(c, { fullName: 'X', phone: '+962791000001', passwordHash: H })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_user_phone' });
    const p = phone();
    await newUser(c, { phone: p });
    await expect(userRepo.createInactive(c, { fullName: 'X', phone: p, passwordHash: H })).rejects.toMatchObject({ code: 'CONFLICT' });
  }));

  test('a malformed phone is refused by the CHECK (INVALID_STATE)', () => t(async c => {
    await expect(userRepo.createInactive(c, { fullName: 'X', phone: '0791234567', passwordHash: H })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_user_phone' });
  }));

  test('activate works once, only from inactive', () => t(async c => {
    const id = await newUser(c, { active: false });
    expect(await userRepo.activate(c, id)).toBe(1);
    expect(await userRepo.activate(c, id)).toBe(0);
    expect((await userRepo.findById(c, id)).status).toBe('active');
    expect(await userRepo.activate(c, 7)).toBe(0); // banned seed user stays banned
  }));
});

describe('userRepo: logins and profile', () => {
  test('failed logins count up and reset', () => t(async c => {
    const id = await newUser(c);
    expect(await userRepo.incrementFailedLogins(c, id)).toBe(1);
    expect(await userRepo.incrementFailedLogins(c, id)).toBe(2);
    expect(await userRepo.resetFailedLogins(c, id)).toBe(1);
    expect((await userRepo.findById(c, id)).failed_logins).toBe(0);
    expect(await userRepo.resetFailedLogins(c, id)).toBe(0);
    expect(await userRepo.incrementFailedLogins(c, 999999)).toBeNull();
  }));

  test('failed_logins stops at 255 instead of overflowing', () => t(async c => {
    const id = await newUser(c);
    await c.query('UPDATE `user` SET failed_logins = 255 WHERE id = ?', [id]);
    expect(await userRepo.incrementFailedLogins(c, id)).toBe(255);
  }));

  test('updateProfile changes only the fields passed, and null clears the photo', () => t(async c => {
    const id = await newUser(c);
    await userRepo.updateProfile(c, id, { fullName: 'New Name', photoPath: 'photos/a.jpg' });
    expect(await userRepo.findById(c, id)).toMatchObject({ full_name: 'New Name', photo_path: 'photos/a.jpg' });
    await userRepo.updateProfile(c, id, { fullName: 'Only Name' });
    expect(await userRepo.findById(c, id)).toMatchObject({ full_name: 'Only Name', photo_path: 'photos/a.jpg' });
    await userRepo.updateProfile(c, id, { photoPath: null });
    expect((await userRepo.findById(c, id)).photo_path).toBeNull();
    expect(await userRepo.updateProfile(c, id, {})).toBe(0);
    expect(await userRepo.updateProfile(c, 8, { fullName: 'Ghost' })).toBe(0); // deleted users cannot be edited
  }));

  test('device token and last mode', () => t(async c => {
    const id = await newUser(c);
    expect(await userRepo.setDeviceToken(c, id, 'tok-123')).toBe(1);
    expect(await userRepo.setLastMode(c, id, 'driver')).toBe(1);
    expect(await userRepo.findById(c, id)).toMatchObject({ device_token: 'tok-123', last_mode: 'driver' });
    await expect(userRepo.setLastMode(c, id, 'admin')).rejects.toThrow(RangeError);
  }));
});

describe('token_version goes up by exactly 1', () => {
  const cases = [
    ['an explicit bump', (c, id) => userRepo.bumpTokenVersion(c, id)],
    ['a password change', (c, id) => userRepo.updatePassword(c, id, 'z'.repeat(60))],
    ['a phone change', (c, id) => userRepo.changePhone(c, id, '+962791999777')],
    ['a ban', (c, id) => userRepo.setStatus(c, id, 'banned')],
    ['a suspension', (c, id) => userRepo.setStatus(c, id, 'suspended')],
    ['anonymize', (c, id) => userRepo.anonymize(c, id)],
  ];
  test.each(cases)('%s', (label, act) => t(async c => {
    const id = await newUser(c);
    const before = await version(c, 'user', id);
    expect(await act(c, id)).toBe(1);
    expect(await version(c, 'user', id)).toBe(before + 1);
  }));

  test('an admin deactivation bumps it, but activating does not', () => t(async c => {
    const id = await adminRepo.create(c, { fullName: 'A', username: 'tmp_admin', passwordHash: H, role: 'support' });
    const before = await version(c, 'admin', id);
    expect(await adminRepo.setActive(c, id, false)).toBe(1);
    expect(await version(c, 'admin', id)).toBe(before + 1);
    expect(await adminRepo.setActive(c, id, false)).toBe(0); // already inactive: no second bump
    expect(await version(c, 'admin', id)).toBe(before + 1);
    expect(await adminRepo.setActive(c, id, true)).toBe(1);
    expect(await version(c, 'admin', id)).toBe(before + 1);
  }));

  test('an explicit admin bump', () => t(async c => {
    const before = await version(c, 'admin', 2);
    await adminRepo.bumpTokenVersion(c, 2);
    expect(await version(c, 'admin', 2)).toBe(before + 1);
  }));

  test('operations that must not log anyone out leave it unchanged', () => t(async c => {
    const id = await newUser(c, { active: false });
    const before = await version(c, 'user', id);
    await userRepo.activate(c, id);
    await userRepo.updateProfile(c, id, { fullName: 'N' });
    await userRepo.setDeviceToken(c, id, 't');
    await userRepo.setLastMode(c, id, 'driver');
    await userRepo.incrementFailedLogins(c, id);
    await userRepo.setStatus(c, id, 'active');
    expect(await version(c, 'user', id)).toBe(before);
  }));
});

describe('userRepo: phone change, status, anonymize', () => {
  test('changePhone to a number someone else owns gives CONFLICT and changes nothing', () => t(async c => {
    const id = await newUser(c);
    const before = await userRepo.findById(c, id);
    await expect(userRepo.changePhone(c, id, '+962791000001')).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_user_phone' });
    expect(await userRepo.findById(c, id)).toEqual(before);
  }));

  test('changePhone moves the number, and the old one is free again', () => t(async c => {
    const old = phone();
    const id = await newUser(c, { phone: old });
    await userRepo.changePhone(c, id, '+962791999778');
    expect((await userRepo.findById(c, id)).phone).toBe('+962791999778');
    expect(await userRepo.findByPhone(c, old)).toBeNull();
  }));

  test('setStatus rejects "deleted" and unknown values, and does nothing to deleted users', () => t(async c => {
    const id = await newUser(c);
    await expect(userRepo.setStatus(c, id, 'deleted')).rejects.toThrow(/anonymize/);
    await expect(userRepo.setStatus(c, id, 'gone')).rejects.toThrow(RangeError);
    expect(await userRepo.setStatus(c, 8, 'active')).toBe(0);
  }));

  test('anonymize affects 0 rows with a balance or a hold, 1 when both are zero', () => t(async c => {
    const withBalance = await newUser(c);
    await c.query('UPDATE `user` SET wallet_balance = 2.50 WHERE id = ?', [withBalance]);
    expect(await userRepo.anonymize(c, withBalance)).toBe(0);
    const withHold = await newUser(c);
    await c.query('UPDATE `user` SET held_balance = 1.00 WHERE id = ?', [withHold]);
    expect(await userRepo.anonymize(c, withHold)).toBe(0);
    const debt = await newUser(c);
    await c.query('UPDATE `user` SET wallet_balance = -0.40 WHERE id = ?', [debt]);
    expect(await userRepo.anonymize(c, debt)).toBe(0); // a debt must be settled first
    const clean = await newUser(c);
    expect(await userRepo.anonymize(c, clean)).toBe(1);
    expect(await userRepo.anonymize(c, clean)).toBe(0); // already deleted
    expect((await userRepo.findById(c, withBalance)).status).toBe('active');
  }));

  test('after anonymize the personal data is gone, chk_user_deleted holds, and the phone can register again', () => t(async c => {
    const p = phone();
    const id = await newUser(c, { phone: p });
    await userRepo.updateProfile(c, id, { photoPath: 'photos/me.jpg' });
    await userRepo.setDeviceToken(c, id, 'tok');
    expect(await userRepo.anonymize(c, id)).toBe(1);
    expect(await userRepo.findById(c, id)).toMatchObject({ full_name: null, phone: null, photo_path: null, device_token: null, status: 'deleted' });
    expect(await userRepo.findByPhone(c, p)).toBeNull();
    const again = await userRepo.createInactive(c, { fullName: 'Back Again', phone: p, passwordHash: H });
    expect(again.created).toBe(true);
    expect(again.id).not.toBe(id);
    // a deleted row cannot be turned back into a half-deleted one
    await expect(mapErrors(() => c.query("UPDATE `user` SET full_name = 'x' WHERE id = ?", [id]))).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_user_deleted' });
  }));

  test('the seeded deleted user (8) and live users keep working through the repo', () => t(async c => {
    expect((await userRepo.findById(c, 8)).status).toBe('deleted');
    expect(await userRepo.anonymize(c, 3)).toBe(0); // Sara has a balance and holds
  }));
});

describe('otpRepo', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const ins = (c, p, at = now, purpose = 'register') => otpRepo.insert(c, { phone: p, purpose, codeHash: H, now: at });

  test('insert sets expires_at to now + 5 minutes', () => t(async c => {
    const p = phone();
    const id = await ins(c, p);
    const [[row]] = await c.query('SELECT created_at, expires_at, attempts FROM otp_code WHERE id = ?', [id]);
    expect(row.created_at.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(row.expires_at.toISOString()).toBe('2026-12-01T10:05:00.000Z');
    expect(row.attempts).toBe(0);
  }));

  test('3 inserts give countSince(now - 15 min) = 3; older ones are not counted', () => t(async c => {
    const p = phone();
    await ins(c, p, new Date(now.getTime() - min(20))); // outside the window
    for (let i = 0; i < 3; i++) await ins(c, p);
    expect(await otpRepo.countSince(c, p, new Date(now.getTime() - min(15)))).toBe(3);
    expect(await otpRepo.countSince(c, p, new Date(now.getTime() - min(30)))).toBe(4);
    expect(await otpRepo.countSince(c, phone(), new Date(0))).toBe(0);
  }));

  test('lastCreatedAt returns the newest creation time, or null', () => t(async c => {
    const p = phone();
    expect(await otpRepo.lastCreatedAt(c, p)).toBeNull();
    await ins(c, p, new Date(now.getTime() - min(3)));
    await ins(c, p, now);
    expect((await otpRepo.lastCreatedAt(c, p)).toISOString()).toBe(now.toISOString());
  }));

  test('findActive returns the newest live code for that purpose', () => t(async c => {
    const p = phone();
    await ins(c, p, new Date(now.getTime() - min(1)));
    const newest = await ins(c, p, now);
    await ins(c, p, new Date(now.getTime() + min(1)), 'password_reset');
    const found = await otpRepo.findActive(c, p, 'register', new Date(now.getTime() + min(2)));
    expect(found.id).toBe(newest);
    expect(await otpRepo.findActive(c, p, 'phone_change', now)).toBeNull();
  }));

  test('findActive finds nothing at now + 6 min', () => t(async c => {
    const p = phone();
    await ins(c, p);
    expect(await otpRepo.findActive(c, p, 'register', new Date(now.getTime() + min(4)))).not.toBeNull();
    expect(await otpRepo.findActive(c, p, 'register', new Date(now.getTime() + min(5)))).toBeNull(); // expires_at > now is false at exactly 5 min
    expect(await otpRepo.findActive(c, p, 'register', new Date(now.getTime() + min(6)))).toBeNull();
  }));

  test('findActive finds nothing after 5 attempts, and attempts cannot go above 5', () => t(async c => {
    const p = phone();
    const id = await ins(c, p);
    for (let i = 0; i < 4; i++) expect(await otpRepo.incrementAttempts(c, id)).toBe(1);
    expect(await otpRepo.findActive(c, p, 'register', now)).not.toBeNull(); // 4 attempts used
    expect(await otpRepo.incrementAttempts(c, id)).toBe(1); // the 5th
    expect(await otpRepo.findActive(c, p, 'register', now)).toBeNull();
    expect(await otpRepo.incrementAttempts(c, id)).toBe(0); // refused, no CHECK error
  }));

  test('after consume findActive finds nothing, but countSince still counts the row (O3)', () => t(async c => {
    const p = phone();
    let id;
    for (let i = 0; i < 3; i++) id = await ins(c, p);
    expect(await otpRepo.findActive(c, p, 'register', now)).not.toBeNull();
    expect(await otpRepo.consume(c, id, now)).toBe(1);
    const [[row]] = await c.query('SELECT expires_at FROM otp_code WHERE id = ?', [id]);
    expect(row.expires_at.toISOString()).toBe(now.toISOString());
    // the other two codes are still live; consume them all
    const [others] = await c.query('SELECT id FROM otp_code WHERE phone = ?', [p]);
    for (const o of others) await otpRepo.consume(c, o.id, now);
    expect(await otpRepo.findActive(c, p, 'register', now)).toBeNull();
    expect(await otpRepo.countSince(c, p, new Date(now.getTime() - min(15)))).toBe(3);
    expect((await c.query('SELECT COUNT(*) AS n FROM otp_code WHERE phone = ?', [p]))[0][0].n).toBe(3);
  }));

  test('consume never extends a code that already expired', () => t(async c => {
    const p = phone();
    const id = await ins(c, p);
    await otpRepo.consume(c, id, new Date(now.getTime() + min(1)));
    await otpRepo.consume(c, id, new Date(now.getTime() + min(4))); // later call must not push expiry forward
    const [[row]] = await c.query('SELECT expires_at FROM otp_code WHERE id = ?', [id]);
    expect(row.expires_at.toISOString()).toBe(new Date(now.getTime() + min(1)).toISOString());
  }));

  test('purgeOlderThan deletes only rows created before the cutoff', () => t(async c => {
    const p = phone();
    await ins(c, p, new Date(now.getTime() - min(60 * 25)));
    await ins(c, p, new Date(now.getTime() - min(60 * 23)));
    await ins(c, p, now);
    const deleted = await otpRepo.purgeOlderThan(c, new Date(now.getTime() - min(60 * 24)));
    expect(deleted).toBeGreaterThanOrEqual(1);
    expect((await c.query('SELECT COUNT(*) AS n FROM otp_code WHERE phone = ?', [p]))[0][0].n).toBe(2);
  }));
});

describe('adminRepo', () => {
  test('findByUsername and findById return seeded admins, or null', () => t(async c => {
    const a = await adminRepo.findByUsername(c, 'finance');
    expect(a).toMatchObject({ id: 3, role: 'finance', is_active: 1 });
    expect(await adminRepo.findById(c, 3)).toEqual(a);
    expect(await adminRepo.findByUsername(c, 'nobody')).toBeNull();
    expect((await adminRepo.findByUsername(c, 'support_old')).is_active).toBe(0);
  }));

  test('create returns the id, a taken username gives CONFLICT, a bad role is refused', () => t(async c => {
    const id = await adminRepo.create(c, { fullName: 'New Admin', username: 'new_admin', passwordHash: H, role: 'verification' });
    expect(await adminRepo.findById(c, id)).toMatchObject({ username: 'new_admin', role: 'verification', is_active: 1, token_version: 0 });
    await expect(adminRepo.create(c, { fullName: 'Dup', username: 'new_admin', passwordHash: H, role: 'support' })).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_admin_username' });
    await expect(adminRepo.create(c, { fullName: 'X', username: 'x1', passwordHash: H, role: 'owner' })).rejects.toThrow(RangeError);
  }));
});

describe('auditRepo', () => {
  test('record inserts a row and list returns it, newest first', () => t(async c => {
    const a = await auditRepo.record(c, { adminId: 2, action: 'ban_user', targetType: 'user', targetId: 7, reason: 'test', now: new Date('2030-01-01T00:00:00Z') });
    const b = await auditRepo.record(c, { adminId: 2, action: 'update_setting', targetType: 'setting', reason: null, now: new Date('2030-01-02T00:00:00Z') });
    const rows = await auditRepo.list(c, { from: new Date('2030-01-01T00:00:00Z') });
    expect(rows.map(r => r.id)).toEqual([b, a]);
    expect(rows[1]).toMatchObject({ admin_id: 2, action: 'ban_user', target_type: 'user', target_id: 7, reason: 'test' });
    expect(rows[0].target_id).toBeNull();
  }));

  test('list filters by admin, action, target, and date range, and caps the limit', () => t(async c => {
    await auditRepo.record(c, { adminId: 4, action: 'approve_driver_document', targetType: 'driver_document', targetId: 99, now: new Date('2031-05-01T00:00:00Z') });
    expect((await auditRepo.list(c, { action: 'approve_driver_document', targetId: 99 }))).toHaveLength(1);
    expect((await auditRepo.list(c, { adminId: 4, targetType: 'driver_document', from: new Date('2031-01-01Z'), to: new Date('2031-06-01Z') }))).toHaveLength(1);
    expect((await auditRepo.list(c, { adminId: 4, from: new Date('2031-06-01Z') }))).toHaveLength(0);
    expect((await auditRepo.list(c, { limit: 1 }))).toHaveLength(1);
    expect((await auditRepo.list(c, { limit: 100000 })).length).toBeLessThanOrEqual(200);
    expect((await auditRepo.list(c, { action: 'no_such_action' }))).toEqual([]);
  }));

  test('record without now uses the column default (UTC)', () => t(async c => {
    const id = await auditRepo.record(c, { adminId: 1, action: 'access_denied', targetType: 'route', reason: 'support tried to read finance data' });
    const [[row]] = await c.query('SELECT ABS(TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP())) AS s FROM audit_log WHERE id = ?', [id]);
    expect(Number(row.s)).toBeLessThan(5);
  }));

  test('record refuses actions that are not snake_case verbs, and an unknown admin', () => t(async c => {
    for (const bad of ['BanUser', 'ban user', 'ban-user', '', 'x'.repeat(51), '_ban']) {
      await expect(auditRepo.record(c, { adminId: 1, action: bad, targetType: 'user' })).rejects.toThrow(RangeError);
    }
    await expect(mapErrors(() => auditRepo.record(c, { adminId: 999999, action: 'ban_user', targetType: 'user' }))).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
  }));

  test('trying to update or delete an audit row gives IMMUTABLE', () => t(async c => {
    const id = await auditRepo.record(c, { adminId: 1, action: 'ban_user', targetType: 'user', targetId: 7, reason: 'original' });
    await expect(mapErrors(() => c.query("UPDATE audit_log SET reason = 'edited' WHERE id = ?", [id]))).rejects.toMatchObject({ code: 'IMMUTABLE' });
    await expect(mapErrors(() => c.query('DELETE FROM audit_log WHERE id = ?', [id]))).rejects.toMatchObject({ code: 'IMMUTABLE' });
    expect((await c.query('SELECT reason FROM audit_log WHERE id = ?', [id]))[0][0].reason).toBe('original');
  }));

  test('the repo exposes no way to edit or delete', () => {
    expect(Object.keys(auditRepo).sort()).toEqual(['list', 'record']);
  });
});

describe('settingRepo.update', () => {
  test('changes the value and returns the previous one', () => t(async c => {
    expect(await settingRepo.update(c, 'rate_per_km_electric', '0.060')).toBe('0.040');
    expect(await settingRepo.get(c, 'rate_per_km_electric')).toBe('0.060');
    expect(await settingRepo.update(c, 'match_radius_km', 2)).toBe('1'); // numbers are stored as text
    expect(await settingRepo.get(c, 'match_radius_km')).toBe('2');
  }));

  test('a value that is not a number gives INVALID_STATE and leaves the setting alone', () => t(async c => {
    for (const bad of ['abc', '-1', '1e5', '', '1,5']) {
      await expect(settingRepo.update(c, 'ef_petrol', bad)).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_setting_number' });
    }
    expect(await settingRepo.get(c, 'ef_petrol')).toBe('0.170');
  }));

  test('an unknown key (deposit_amount is not a setting) throws', () => t(async c => {
    await expect(settingRepo.update(c, 'deposit_amount', '1.00')).rejects.toThrow(/Unknown setting/);
  }));

  test('the audit row is written with the update, in the same transaction', () => t(async c => {
    const previous = await settingRepo.update(c, 'commission_per_ride', '0.12');
    const id = await auditRepo.record(c, { adminId: 1, action: 'update_setting', targetType: 'setting', reason: `commission_per_ride: ${previous} -> 0.12` });
    expect(id).toBeGreaterThan(0);
  }));
});

test('nothing above leaked: the seeded database is unchanged after all rollbacks', async () => {
  const [[r]] = await pool.query(`SELECT (SELECT COUNT(*) FROM \`user\`) AS users, (SELECT COUNT(*) FROM \`admin\`) AS admins,
    (SELECT COUNT(*) FROM audit_log) AS audits, (SELECT setting_value FROM setting WHERE setting_key = 'rate_per_km_electric') AS rate`);
  expect(r).toEqual({ users: 10, admins: 5, audits: 21, rate: '0.040' });
});
