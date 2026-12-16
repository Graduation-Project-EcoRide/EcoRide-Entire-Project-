// Backend phase B5: registration, login, lockout and unlock, password reset, logout (UC-01, UC-02, F28, F29).
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const userRepo = require('../../src/db/userRepo');

const SARA = 3, KHALED = 4, DANA = 7, LINA = 9;
let ctx;
const auth = token => ({ Authorization: `Bearer ${token}` });
const post = (path, body) => request(ctx.app).post(`/api/v1${path}`).send(body);
const login = (phone, password = 'Test@1234') => post('/auth/login', { phone, password });
const KHALED_PHONE = '0791000004';

// The per-IP limits are raised here; they get their own test below.
beforeAll(async () => { ctx = await makeApp({ deps: { limits: { otp: 1000, login: 1000 } } }); });
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => ctx.otp.clear());

describe('registration (UC-01)', () => {
  test('register -> code sent -> verify -> 201 with a working token', async () => {
    const res = await post('/auth/register', { fullName: 'New Person', phone: '0790000111', password: 'Strong123' });
    expect(res.status).toBe(202);
    expect(res.body.data).toEqual({ phone: '+962790000111', otpSent: true, resendAfterSec: 60 });
    expect(ctx.otp.sent).toHaveLength(1);
    expect(ctx.otp.sent[0]).toMatchObject({ phone: '+962790000111', purpose: 'register' });

    const [[pending]] = await ctx.pool.query("SELECT status, full_name FROM `user` WHERE phone = '+962790000111'");
    expect(pending).toEqual({ status: 'inactive', full_name: 'New Person' });

    const verify = await post('/auth/register/verify', { phone: '+962790000111', code: ctx.otp.lastCode('+962790000111') });
    expect(verify.status).toBe(201);
    expect(verify.body.data.user).toMatchObject({ fullName: 'New Person', phone: '+962790000111', status: 'active', driver: null, photoUrl: null });
    expect(verify.body.data.user.wallet).toEqual({ balance: '0.00', held: '0.00', available: '0.00' });
    expect(JSON.stringify(verify.body)).not.toMatch(/password|token_version/i);

    const token = verify.body.data.token;
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(token))).status).toBe(204); // a user token works on a user route
    expect((await request(ctx.app).get('/api/v1/admin/me').set(auth(token))).status).toBe(401); // and not on an admin route
  });

  test('the phone of an active user -> 409; an unverified phone is re-registered, not duplicated', async () => {
    const taken = await post('/auth/register', { fullName: 'Someone', phone: KHALED_PHONE, password: 'Strong123' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('PHONE_ALREADY_REGISTERED');
    expect(ctx.otp.sent).toHaveLength(0);

    const again = await post('/auth/register', { fullName: 'Lina New Name', phone: '+962791000009', password: 'LinaNew123' });
    expect(again.status).toBe(202);
    const [rows] = await ctx.pool.query("SELECT id, full_name, status FROM `user` WHERE phone = '+962791000009'");
    expect(rows).toEqual([{ id: LINA, full_name: 'Lina New Name', status: 'inactive' }]);
  });

  test('invalid input -> 422 with the field path', async () => {
    const badPhone = await post('/auth/register', { fullName: 'Name', phone: '12345', password: 'Strong123' });
    expect(badPhone.status).toBe(422);
    expect(badPhone.body.error.details.map(d => d.path)).toContain('phone');
    const weak = await post('/auth/register', { fullName: 'Name', phone: '0790000222', password: 'abcdefgh' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.details.map(d => d.path)).toContain('password');
    expect((await post('/auth/register', { fullName: 'N', phone: '0790000222', password: 'Strong123' })).status).toBe(422); // name too short
    expect(ctx.otp.sent).toHaveLength(0);
  });

  test('verify: a wrong code reports attemptsLeft; a phone with no pending registration gets the same answer', async () => {
    await post('/auth/register', { fullName: 'Verify Me', phone: '0790000333', password: 'Strong123' });
    const real = ctx.otp.lastCode('+962790000333');
    const wrong = await post('/auth/register/verify', { phone: '0790000333', code: real === '00000' ? '11111' : '00000' });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error).toMatchObject({ code: 'OTP_INVALID_OR_EXPIRED', details: { attemptsLeft: 4 } });
    const nobody = await post('/auth/register/verify', { phone: '0790000999', code: '12345' });
    expect(nobody.status).toBe(422);
    expect(nobody.body.error.code).toBe('OTP_INVALID_OR_EXPIRED');
    expect((await post('/auth/register/verify', { phone: KHALED_PHONE, code: '12345' })).status).toBe(422); // an active account is not "pending"
    expect((await post('/auth/register/verify', { phone: '0790000333', code: '123' })).status).toBe(422); // not 5 digits
  });

  test('otp/resend: register needs a pending account; a second code too soon -> 429', async () => {
    const none = await post('/auth/otp/resend', { phone: '0790000777', purpose: 'register' });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe('NOTHING_TO_VERIFY');
    await post('/auth/register', { fullName: 'Resend Me', phone: '0790000444', password: 'Strong123' });
    const soon = await post('/auth/otp/resend', { phone: '0790000444', purpose: 'register' });
    expect(soon.status).toBe(429);
    expect(soon.body.error.code).toBe('OTP_RESEND_TOO_SOON');
    expect(soon.body.error.details.retryAfterSec).toBeGreaterThan(0);
  });
});

describe('login (UC-02)', () => {
  test('a good login -> 200 with the user, the wallet and the ratings', async () => {
    const res = await login(KHALED_PHONE);
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: KHALED, status: 'active', lastMode: 'passenger', driver: null });
    expect(res.body.data.user.wallet).toEqual({ balance: '16.30', held: '3.00', available: '13.30' });
    expect(res.body.data.user.rating.asPassenger).toEqual({ average: null, count: 0 });
    expect(new Date(res.body.data.expiresAt).getTime() - Date.now()).toBeGreaterThan(29.9 * 24 * 3600 * 1000);
  });

  test('a driver gets the driver block', async () => {
    const res = await login('+962791000001');
    expect(res.body.data.user.driver).toEqual({
      status: 'approved',
      vehicle: { plateNumber: '12-34567', model: 'Nissan Leaf', color: 'White', type: 'electric', seatCapacity: 4 },
      reverificationDate: '2033-12-31',
      pendingVehicleChange: false,
    });
    expect(res.body.data.user.lastMode).toBe('driver');
    expect(res.body.data.user.rating.asDriver).toEqual({ average: 4.5, count: 2 });
  });

  test('unknown phone and wrong password -> 401; only an existing account reports attemptsLeft', async () => {
    const unknown = await login('0790009999');
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.details).toBeUndefined();
    const wrong = await login(KHALED_PHONE, 'Wrong@1234');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.details).toEqual({ attemptsLeft: 4 });
    expect((await login(KHALED_PHONE)).status).toBe(200); // a good login resets the counter
    expect((await login(KHALED_PHONE, 'Wrong@1234')).body.error.details).toEqual({ attemptsLeft: 4 });
  });

  test('5 wrong passwords lock the account (423); the right password is still refused; the OTP unlocks it', async () => {
    await userRepo.resetFailedLogins(ctx.pool, KHALED);
    for (const left of [4, 3, 2, 1]) {
      const r = await login(KHALED_PHONE, 'Wrong@1234');
      expect([r.status, r.body.error.details.attemptsLeft]).toEqual([401, left]);
    }
    const locked = await login(KHALED_PHONE, 'Wrong@1234');
    expect(locked.status).toBe(423);
    expect(locked.body.error).toMatchObject({ code: 'LOGIN_LOCKED', details: { otpRequired: true } });
    expect((await login(KHALED_PHONE)).status).toBe(423); // right password, still locked

    const resend = await post('/auth/otp/resend', { phone: KHALED_PHONE, purpose: 'login_unlock' });
    expect(resend.status).toBe(202);
    const code = ctx.otp.lastCode('+962791000004');
    expect(ctx.otp.sent[0].purpose).toBe('login_unlock');
    const wrongCode = await post('/auth/login/unlock', { phone: KHALED_PHONE, code: code === '00000' ? '11111' : '00000' });
    expect(wrongCode.status).toBe(422);
    expect((await login(KHALED_PHONE)).status).toBe(423); // still locked
    expect((await post('/auth/login/unlock', { phone: KHALED_PHONE, code })).status).toBe(204);
    expect((await login(KHALED_PHONE)).status).toBe(200);
    const [[u]] = await ctx.pool.query('SELECT failed_logins FROM `user` WHERE id = ?', [KHALED]);
    expect(u.failed_logins).toBe(0);
  });

  test('banned -> 403 ACCOUNT_BANNED; suspended -> 403; an unverified account -> 403 ACCOUNT_NOT_VERIFIED', async () => {
    const banned = await login('+962791000007');
    expect([banned.status, banned.body.error.code, banned.body.error.message]).toEqual([403, 'ACCOUNT_BANNED', 'This account has been banned.']);
    const suspended = await login('+962791000006');
    expect([suspended.status, suspended.body.error.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);

    await post('/auth/register', { fullName: 'Not Verified', phone: '0790000555', password: 'Strong123' });
    const inactive = await login('0790000555', 'Strong123');
    expect([inactive.status, inactive.body.error.code]).toEqual([403, 'ACCOUNT_NOT_VERIFIED']);
    // a wrong password is still just a wrong password
    expect((await login('0790000555', 'Wrong@1234')).status).toBe(401);
    expect((await ctx.pool.query('SELECT id FROM `user` WHERE id = ?', [DANA]))[0]).toHaveLength(1);
  });

  test('a deleted account cannot log in', async () => {
    expect((await login('+962791000008')).status).toBe(401);
  });
});

describe('password reset (F29)', () => {
  test('forgot -> reset: the old token and the old password stop working, the new one works', async () => {
    const oldToken = await ctx.userToken(SARA);
    expect((await post('/auth/password/forgot', { phone: '0791000003' })).status).toBe(202);
    expect(ctx.otp.sent[0]).toMatchObject({ phone: '+962791000003', purpose: 'password_reset' });
    const code = ctx.otp.lastCode('+962791000003');

    const weak = await post('/auth/password/reset', { phone: '0791000003', code, newPassword: 'short' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_FAILED');
    expect((await post('/auth/password/reset', { phone: '0791000003', code: code === '00000' ? '11111' : '00000', newPassword: 'NewPass123' })).status).toBe(422);

    await ctx.pool.query("UPDATE `user` SET device_token = 'old-device' WHERE id = ?", [SARA]);
    const dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
    expect((await post('/auth/password/reset', { phone: '0791000003', code, newPassword: 'NewPass123' })).status).toBe(204);
    // the old sessions' sockets close and the old device stops getting pushes
    expect(dispatch.mock.calls.flatMap(([items]) => items)).toContainEqual({ to: 'disconnect', userId: SARA });
    dispatch.mockRestore();
    expect((await userRepo.findById(ctx.pool, SARA)).device_token).toBeNull();
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(oldToken))).status).toBe(401);
    expect((await login('0791000003')).status).toBe(401);
    expect((await login('0791000003', 'NewPass123')).status).toBe(200);
    expect((await post('/auth/password/reset', { phone: '0791000003', code, newPassword: 'Another123' })).status).toBe(422); // the code is used up
  });

  test('forgot for an unknown, banned or unverified phone -> 202 and nothing is sent', async () => {
    for (const phone of ['0790009998', '+962791000007', '+962791000008']) {
      const res = await post('/auth/password/forgot', { phone });
      expect(res.status).toBe(202);
      expect(res.body.data).toEqual({ resendAfterSec: 60 });
    }
    expect((await post('/auth/otp/resend', { phone: '0790009997', purpose: 'password_reset' })).status).toBe(202);
    expect((await post('/auth/otp/resend', { phone: '0790009997', purpose: 'login_unlock' })).status).toBe(202);
    expect(ctx.otp.sent).toHaveLength(0);
  });

  test('reset for a phone that never asked for a code -> 422 and the password is unchanged', async () => {
    const res = await post('/auth/password/reset', { phone: '0791000004', code: '12345', newPassword: 'NewPass123' });
    expect(res.status).toBe(422);
    expect((await login(KHALED_PHONE)).status).toBe(200);
  });
});

describe('logout', () => {
  test('logout clears the device token but keeps other sessions', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'device-token-4');
    const token = await ctx.userToken(KHALED);
    const other = await ctx.userToken(KHALED);
    expect((await request(ctx.app).post('/api/v1/auth/logout')).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(token))).status).toBe(204);
    const [[u]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [KHALED]);
    expect(u.device_token).toBeNull();
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(other))).status).toBe(204); // tokens still valid
  });

  test('logout-all ends every token of the user', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'device-token-4');
    const a = await ctx.userToken(KHALED);
    const b = await ctx.userToken(KHALED);
    expect((await request(ctx.app).post('/api/v1/auth/logout-all').set(auth(a))).status).toBe(204);
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(a))).status).toBe(401);
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(auth(b))).status).toBe(401);
    const [[u]] = await ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [KHALED]);
    expect(u.device_token).toBeNull();
    expect((await login(KHALED_PHONE)).status).toBe(200); // a new login works
  });
});

describe('IP limits', () => {
  test('with an OTP limit of 2, the 3rd OTP-sending request from one IP -> 429 RATE_LIMITED', async () => {
    const limited = await makeApp({ deps: { limits: { otp: 2 } } });
    try {
      const send = () => request(limited.app).post('/api/v1/auth/password/forgot').send({ phone: '0790008888' });
      expect((await send()).status).toBe(202);
      expect((await send()).status).toBe(202);
      const res = await send();
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });

  test('with a login limit of 2, the 3rd login from one IP -> 429', async () => {
    const limited = await makeApp({ deps: { limits: { login: 2 } } });
    try {
      const attempt = () => request(limited.app).post('/api/v1/auth/login').send({ phone: '0790008887', password: 'Whatever1' });
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
