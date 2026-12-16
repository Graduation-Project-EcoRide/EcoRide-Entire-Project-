// Backend phase B7: profile, photo upload, public profile, mode, device token, phone change, account deletion, private file store.
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const userRepo = require('../../src/db/userRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');
const { createFileStore } = require('../../src/lib/files');
const { sniff } = require('../../src/middleware/upload');
const { loadAppConfig } = require('../../src/config/app');

// A real 1x1 PNG and the first bytes of a JPEG and a PDF.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PDF = Buffer.from('%PDF-1.4\n%fake\n');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5, YOUSEF = 10;
let ctx, n = 0;
const auth = token => ({ Authorization: `Bearer ${token}` });
const as = async id => auth(await ctx.userToken(id));
const api = () => request(ctx.app);
const newPhone = () => '+96279000' + String(7000 + ++n).padStart(4, '0');
const uploadDir = () => ctx.deps.uploadDir;
const photoPathOf = async id => (await ctx.pool.query('SELECT photo_path FROM `user` WHERE id = ?', [id]))[0][0].photo_path;

// A fresh active user with the given completed wallet movement (cents; 0 = none).
async function newUser(balanceCents = 0) {
  const phone = newPhone();
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: 'Temp User', phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (balanceCents > 0) {
    await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: balanceCents, cliqReference: `T7-${++n}-${Date.now()}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  } else if (balanceCents < 0) {
    await walletRepo.post(ctx.pool, { userId: id, type: 'compensation', amountCents: balanceCents });
  }
  return { id, phone };
}

beforeAll(async () => { ctx = await makeApp({ deps: { limits: { otp: 1000, login: 1000 } } }); });
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => ctx.otp.clear());

describe('my profile', () => {
  test('GET /me: a driver sees the driver block and wallet', async () => {
    const res = await api().get('/api/v1/me').set(await as(LAYLA));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: LAYLA, fullName: 'Layla Haddad', status: 'active', lastMode: 'driver' });
    expect(res.body.data.driver).toMatchObject({ status: 'approved', pendingVehicleChange: false });
    expect(res.body.data.wallet).toEqual({ balance: '12.65', held: '0.00', available: '12.65' });
    expect((await api().get('/api/v1/me')).status).toBe(401);
  });

  test('PATCH /me changes the name; bad input is refused', async () => {
    const res = await api().patch('/api/v1/me').set(await as(SARA)).send({ fullName: '  Sara K.  ' });
    expect(res.status).toBe(200);
    expect(res.body.data.fullName).toBe('Sara K.');
    expect((await api().patch('/api/v1/me').set(await as(SARA)).send({ fullName: 'S' })).status).toBe(422);
    expect((await api().patch('/api/v1/me').set(await as(SARA)).send({ phone: '0791234567' })).status).toBe(422); // only fullName
  });
});

describe('profile photo', () => {
  test('a real PNG is saved privately; another user can view it; replacing removes the old file; deleting removes it', async () => {
    const headers = await as(KHALED);
    const up = await api().put('/api/v1/me/photo').set(headers).attach('photo', PNG, 'me.png');
    expect(up.status).toBe(200);
    expect(up.body.data.photoUrl).toBe(`/api/v1/users/${KHALED}/photo`);
    const first = await photoPathOf(KHALED);
    expect(first).toMatch(new RegExp(`^photos/${KHALED}/[0-9a-f-]{36}\\.png$`));
    expect(fs.existsSync(path.join(uploadDir(), ...first.split('/')))).toBe(true);

    const view = await api().get(`/api/v1/users/${KHALED}/photo`).set(await as(SARA));
    expect(view.status).toBe(200);
    expect(view.headers['content-type']).toMatch(/image\/png/);
    expect(view.headers['cache-control']).toBe('private, max-age=300');
    expect(Buffer.from(view.body).equals(PNG)).toBe(true);
    expect((await api().get(`/api/v1/users/${KHALED}/photo`).set(auth(await ctx.adminToken(2)))).status).toBe(200); // an admin too
    expect((await api().get(`/api/v1/users/${KHALED}/photo`)).status).toBe(401); // never public

    const again = await api().put('/api/v1/me/photo').set(headers).attach('photo', JPEG, 'new.jpg');
    expect(again.status).toBe(200);
    const second = await photoPathOf(KHALED);
    expect(second).toMatch(/\.jpg$/);
    expect(fs.existsSync(path.join(uploadDir(), ...first.split('/')))).toBe(false); // the old file is gone
    expect(fs.existsSync(path.join(uploadDir(), ...second.split('/')))).toBe(true);

    expect((await api().delete('/api/v1/me/photo').set(headers)).status).toBe(204);
    expect(await photoPathOf(KHALED)).toBeNull();
    expect(fs.existsSync(path.join(uploadDir(), ...second.split('/')))).toBe(false);
    expect((await api().get(`/api/v1/users/${KHALED}/photo`).set(await as(SARA))).status).toBe(404);
  });

  test('a text file named .png -> 415; a PDF -> 415; 6 MB -> 413; no file -> 422 FILE_REQUIRED', async () => {
    const headers = await as(SARA);
    const fake = await api().put('/api/v1/me/photo').set(headers).attach('photo', Buffer.from('hello, I am not an image'), 'fake.png');
    expect([fake.status, fake.body.error.code]).toEqual([415, 'UNSUPPORTED_FILE_TYPE']);
    const pdf = await api().put('/api/v1/me/photo').set(headers).attach('photo', PDF, 'doc.pdf');
    expect(pdf.status).toBe(415);
    const big = await api().put('/api/v1/me/photo').set(headers).attach('photo', Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]), 'big.png');
    expect([big.status, big.body.error.code]).toEqual([413, 'FILE_TOO_LARGE']);
    const none = await api().put('/api/v1/me/photo').set(headers).field('note', 'no file here');
    expect([none.status, none.body.error.code]).toEqual([422, 'FILE_REQUIRED']);
    const wrongField = await api().put('/api/v1/me/photo').set(headers).attach('avatar', PNG, 'x.png');
    expect(wrongField.status).toBe(422);
    expect(await photoPathOf(SARA)).toBeNull(); // nothing was stored
    expect(fs.existsSync(path.join(uploadDir(), 'photos', String(SARA)))).toBe(false);
  });

  test('a stored path that points at a missing file gives 404 FILE_MISSING', async () => {
    await ctx.pool.query("UPDATE `user` SET photo_path = 'photos/5/ghost.png' WHERE id = ?", [NOUR]);
    const res = await api().get(`/api/v1/users/${NOUR}/photo`).set(await as(SARA));
    expect([res.status, res.body.error.code]).toEqual([404, 'FILE_MISSING']);
    await ctx.pool.query('UPDATE `user` SET photo_path = NULL WHERE id = ?', [NOUR]);
  });
});

describe('public profile', () => {
  test('shows name, ratings, reviews and the vehicle, and never the phone', async () => {
    const res = await api().get(`/api/v1/users/${LAYLA}/profile`).set(await as(SARA));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: LAYLA, fullName: 'Layla Haddad', photoUrl: null, isDriver: true,
      vehicle: { model: 'Nissan Leaf', color: 'White', type: 'electric' },
      rating: { asDriver: { average: 4.5, count: 2 }, asPassenger: { average: null, count: 0 } },
    });
    expect(res.body.data.reviews).toEqual([{ rating: 5, review: 'Great ride, very clean car', role: 'driver', at: '2026-10-12T08:20:00.000Z' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/phone|\+96279/);
  });

  test('a passenger and a pending driver have no vehicle; deleted and unknown users are 404; a bad id is 422', async () => {
    const sara = (await api().get(`/api/v1/users/${SARA}/profile`).set(await as(KHALED))).body.data;
    expect([sara.isDriver, sara.vehicle]).toEqual([false, null]);
    const nour = (await api().get(`/api/v1/users/${NOUR}/profile`).set(await as(KHALED))).body.data;
    expect([nour.isDriver, nour.vehicle]).toEqual([false, null]); // a pending driver is not shown as one
    expect((await api().get('/api/v1/users/8/profile').set(await as(KHALED))).status).toBe(404);
    expect((await api().get('/api/v1/users/99999/profile').set(await as(KHALED))).status).toBe(404);
    expect((await api().get('/api/v1/users/abc/profile').set(await as(KHALED))).status).toBe(422);
    expect((await api().get(`/api/v1/users/${LAYLA}/profile`)).status).toBe(401);
  });
});

describe('mode and device token', () => {
  test('driver mode needs an approved driver role', async () => {
    const denied = await api().patch('/api/v1/me/mode').set(await as(SARA)).send({ mode: 'driver' });
    expect([denied.status, denied.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
    const pending = await api().patch('/api/v1/me/mode').set(await as(NOUR)).send({ mode: 'driver' });
    expect(pending.status).toBe(403);
    const ok = await api().patch('/api/v1/me/mode').set(await as(LAYLA)).send({ mode: 'passenger' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.lastMode).toBe('passenger');
    const back = await api().patch('/api/v1/me/mode').set(await as(LAYLA)).send({ mode: 'driver' });
    expect(back.body.data.lastMode).toBe('driver');
    expect((await ctx.pool.query('SELECT last_mode FROM `user` WHERE id = ?', [LAYLA]))[0][0].last_mode).toBe('driver');
    expect((await api().patch('/api/v1/me/mode').set(await as(SARA)).send({ mode: 'passenger' })).status).toBe(200); // everyone may be a passenger
    expect((await api().patch('/api/v1/me/mode').set(await as(SARA)).send({ mode: 'pilot' })).status).toBe(422);
  });

  test('device token: set, replace, clear, and reject nonsense', async () => {
    const headers = await as(SARA);
    const token = () => ctx.pool.query('SELECT device_token FROM `user` WHERE id = ?', [SARA]).then(r => r[0][0].device_token);
    expect((await api().put('/api/v1/me/device-token').set(headers).send({ token: 'fcm-token-1' })).status).toBe(204);
    expect(await token()).toBe('fcm-token-1');
    expect((await api().put('/api/v1/me/device-token').set(headers).send({ token: 'fcm-token-2' })).status).toBe(204);
    expect(await token()).toBe('fcm-token-2');
    expect((await api().delete('/api/v1/me/device-token').set(headers)).status).toBe(204);
    expect(await token()).toBeNull();
    expect((await api().put('/api/v1/me/device-token').set(headers).send({ token: 'x'.repeat(256) })).status).toBe(422);
    expect((await api().put('/api/v1/me/device-token').set(headers).send({ token: '' })).status).toBe(422);
  });
});

describe('phone change (FR25)', () => {
  test('wrong password, the same number, and a number that belongs to an account are all refused; nothing is sent', async () => {
    const headers = await as(SARA);
    const wrongPw = await api().post('/api/v1/me/phone/otp').set(headers).send({ newPhone: '0790000222', password: 'Wrong@1234' });
    expect([wrongPw.status, wrongPw.body.error.code]).toEqual([422, 'INVALID_PASSWORD']);
    const same = await api().post('/api/v1/me/phone/otp').set(headers).send({ newPhone: '0791000003', password: 'Test@1234' });
    expect([same.status, same.body.error.code]).toEqual([422, 'SAME_PHONE']);
    const taken = await api().post('/api/v1/me/phone/otp').set(headers).send({ newPhone: '0791000004', password: 'Test@1234' });
    expect([taken.status, taken.body.error.code]).toEqual([409, 'PHONE_ALREADY_REGISTERED']);
    const unverified = await api().post('/api/v1/me/phone/otp').set(headers).send({ newPhone: '0791000009', password: 'Test@1234' });
    expect(unverified.status).toBe(409);
    expect(ctx.otp.sent).toHaveLength(0);
  });

  test('password -> code to the NEW number -> the number changes, old tokens die, the new token works', async () => {
    const oldHeaders = await as(SARA);
    const otp = await api().post('/api/v1/me/phone/otp').set(oldHeaders).send({ newPhone: '0790000222', password: 'Test@1234' });
    expect(otp.status).toBe(202);
    expect(ctx.otp.sent).toHaveLength(1);
    expect(ctx.otp.sent[0]).toMatchObject({ phone: '+962790000222', purpose: 'phone_change' });
    const code = ctx.otp.lastCode('+962790000222');

    const wrong = await api().post('/api/v1/me/phone').set(oldHeaders).send({ newPhone: '0790000222', code: code === '00000' ? '11111' : '00000' });
    expect(wrong.status).toBe(422);
    const done = await api().post('/api/v1/me/phone').set(oldHeaders).send({ newPhone: '0790000222', code });
    expect(done.status).toBe(200);
    expect(done.body.data.user.phone).toBe('+962790000222');

    expect((await api().get('/api/v1/me').set(oldHeaders)).status).toBe(401); // the old session is over
    const me = await api().get('/api/v1/me').set(auth(done.body.data.token));
    expect(me.status).toBe(200);
    expect(me.body.data.phone).toBe('+962790000222');
    expect((await api().post('/api/v1/auth/login').send({ phone: '0790000222', password: 'Test@1234' })).status).toBe(200);
    expect((await api().post('/api/v1/auth/login').send({ phone: '0791000003', password: 'Test@1234' })).status).toBe(401);
  });

  test('the code is bound to the number: a code for another number does not change this one', async () => {
    const headers = await as(KHALED);
    await api().post('/api/v1/me/phone/otp').set(headers).send({ newPhone: '0790000333', password: 'Test@1234' });
    const code = ctx.otp.lastCode('+962790000333');
    const res = await api().post('/api/v1/me/phone').set(headers).send({ newPhone: '0790000444', code });
    expect(res.status).toBe(422);
    expect((await userRepo.findById(ctx.pool, KHALED)).phone).toBe('+962791000004');
  });
});

describe('account deletion (UC-23)', () => {
  const requestCode = (headers, pw = 'Test@1234') => api().post('/api/v1/me/deletion/otp').set(headers).send({ password: pw });
  const del = (headers, code) => api().delete('/api/v1/me').set(headers).send({ code });

  test('a user with live bookings is refused, lists them, and the code is not used up', async () => {
    const headers = await as(KHALED);
    expect((await requestCode(headers)).status).toBe(202);
    const code = ctx.otp.lastCode('+962791000004');
    const res = await del(headers, code);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'ACCOUNT_HAS_ACTIVE_ITEMS', details: { bookingIds: [5, 8], rideIds: [] } });
    const [[row]] = await ctx.pool.query("SELECT attempts, expires_at FROM otp_code WHERE phone = '+962791000004' AND purpose = 'account_deletion' ORDER BY id DESC LIMIT 1");
    expect(row.attempts).toBe(0);
    expect(row.expires_at.getTime()).toBeGreaterThan(Date.now()); // not consumed
    expect((await userRepo.findById(ctx.pool, KHALED)).status).toBe('active');
  });

  test('a driver with active rides is refused and the rides are listed', async () => {
    const headers = await as(LAYLA);
    await requestCode(headers);
    const res = await del(headers, ctx.otp.lastCode('+962791000001'));
    expect(res.status).toBe(409);
    expect(res.body.error.details.rideIds).toEqual([3, 4]);
  });

  test('money in the wallet -> 409 WALLET_NOT_EMPTY; a negative balance -> 422 NEGATIVE_BALANCE', async () => {
    const rich = await newUser(500);
    const richHeaders = await as(rich.id);
    await requestCode(richHeaders);
    const r1 = await del(richHeaders, ctx.otp.lastCode(rich.phone));
    expect([r1.status, r1.body.error.code]).toEqual([409, 'WALLET_NOT_EMPTY']);

    const poor = await newUser(-300);
    const poorHeaders = await as(poor.id);
    await requestCode(poorHeaders);
    const r2 = await del(poorHeaders, ctx.otp.lastCode(poor.phone));
    expect([r2.status, r2.body.error.code]).toEqual([422, 'NEGATIVE_BALANCE']);
  });

  test('wrong password for the code request -> 422; a wrong code deletes nothing', async () => {
    const u = await newUser();
    const headers = await as(u.id);
    const bad = await requestCode(headers, 'Wrong@1234');
    expect([bad.status, bad.body.error.code]).toEqual([422, 'INVALID_PASSWORD']);
    expect(ctx.otp.sent).toHaveLength(0);
    await requestCode(headers);
    const code = ctx.otp.lastCode(u.phone);
    const wrong = await del(headers, code === '00000' ? '11111' : '00000');
    expect([wrong.status, wrong.body.error.code]).toEqual([422, 'OTP_INVALID_OR_EXPIRED']);
    expect((await userRepo.findById(ctx.pool, u.id)).status).toBe('active');
  });

  test('a clean account is deleted: personal data gone, records kept, plate released, phone reusable, tokens dead', async () => {
    const headers = await as(YOUSEF);
    await api().put('/api/v1/me/photo').set(headers).attach('photo', PNG, 'y.png');
    const photo = await photoPathOf(YOUSEF);
    expect(fs.existsSync(path.join(uploadDir(), ...photo.split('/')))).toBe(true);

    expect((await requestCode(headers)).status).toBe(202);
    const res = await del(headers, ctx.otp.lastCode('+962791000010'));
    expect(res.status).toBe(204);

    const [[u]] = await ctx.pool.query('SELECT status, full_name, phone, photo_path, device_token FROM `user` WHERE id = ?', [YOUSEF]);
    expect(u).toEqual({ status: 'deleted', full_name: null, phone: null, photo_path: null, device_token: null });
    expect(fs.existsSync(path.join(uploadDir(), ...photo.split('/')))).toBe(false);
    const [[d]] = await ctx.pool.query('SELECT plate_number, pending_vehicle FROM driver_profile WHERE user_id = ?', [YOUSEF]);
    expect(d).toEqual({ plate_number: 'DEL-10', pending_vehicle: null });
    const [docs] = await ctx.pool.query('SELECT id FROM driver_document WHERE driver_id = ?', [YOUSEF]);
    expect(docs.length).toBeGreaterThan(0); // records are kept

    expect((await api().get('/api/v1/me').set(headers)).status).toBe(401);
    expect((await api().post('/api/v1/auth/login').send({ phone: '0791000010', password: 'Test@1234' })).status).toBe(401);
    ctx.clock.advance(61 * 1000); // the deletion code was sent to this number a moment ago: one code per 60 s per number, across purposes
    const again = await api().post('/api/v1/auth/register').send({ fullName: 'Yousef Again', phone: '0791000010', password: 'Strong123' });
    expect(again.status).toBe(202); // the phone is free again
    expect((await api().get(`/api/v1/users/${YOUSEF}/profile`).set(await as(SARA))).status).toBe(404);
  });
});

describe('private file store', () => {
  test('save, open, exists and remove work; a path outside the folder is never served', async () => {
    const dir = path.join(uploadDir(), '..', `files-unit-${process.pid}`);
    const store = createFileStore(dir);
    try {
      const rel = await store.save({ kind: 'documents', userId: 7, buffer: PDF, ext: 'pdf' });
      expect(rel).toMatch(/^documents\/7\/[0-9a-f-]{36}\.pdf$/);
      expect(await store.exists(rel)).toBe(true);
      const file = await store.open(rel);
      expect([file.ext, file.contentType, file.size]).toEqual(['pdf', 'application/pdf', PDF.length]);
      file.stream.destroy();
      await store.remove(rel);
      expect(await store.exists(rel)).toBe(false);
      await store.remove(rel); // already gone: fine

      for (const bad of ['../secret.txt', 'documents/../../x', '/etc/passwd', 'C:\\Windows\\win.ini', '', null]) {
        await expect(store.open(bad)).rejects.toMatchObject({ code: 'FILE_MISSING' });
        expect(await store.exists(bad)).toBe(false);
      }
      await expect(store.save({ kind: 'secrets', userId: 1, buffer: PDF, ext: 'pdf' })).rejects.toThrow(RangeError);
      await expect(store.save({ kind: 'photos', userId: 1, buffer: PDF, ext: 'exe' })).rejects.toThrow(RangeError);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('type sniffing looks at the first bytes only', () => {
    expect([sniff(PNG), sniff(JPEG), sniff(PDF), sniff(Buffer.from('GIF89a')), sniff(Buffer.alloc(0))]).toEqual(['png', 'jpeg', 'pdf', null, null]);
  });

  test('UPLOAD_DIR defaults to code/backend/storage and a relative value is taken from code/backend', () => {
    const secrets = { JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), OSRM_URL: 'http://localhost:5000', NOMINATIM_URL: 'http://localhost:8080' };
    expect(loadAppConfig(secrets).uploadDir).toBe(path.resolve(__dirname, '..', '..', 'storage'));
    expect(loadAppConfig({ ...secrets, UPLOAD_DIR: 'other-storage' }).uploadDir).toBe(path.resolve(__dirname, '..', '..', 'other-storage'));
    expect(path.isAbsolute(loadAppConfig({ ...secrets, UPLOAD_DIR: process.cwd() }).uploadDir)).toBe(true);
  });
});

describe('password change while signed in (F51)', () => {
  test('wrong current password is 422; a weak new one is 422; nothing changes', async () => {
    const headers = await as(KHALED);
    const wrong = await api().post('/api/v1/me/password').set(headers).send({ currentPassword: 'Nope1234', newPassword: 'NewPass123' });
    expect([wrong.status, wrong.body.error.code]).toEqual([422, 'INVALID_PASSWORD']);
    const weak = await api().post('/api/v1/me/password').set(headers).send({ currentPassword: 'Test@1234', newPassword: 'short' });
    expect([weak.status, weak.body.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    expect((await api().get('/api/v1/me').set(headers)).status).toBe(200);
    expect((await api().post('/api/v1/me/password').send({ currentPassword: 'Test@1234', newPassword: 'NewPass123' })).status).toBe(401);
  });

  test('the right one: a new token works, older tokens and the old password stop working, sockets close, the device token stays', async () => {
    const oldHeaders = await as(KHALED);
    await ctx.pool.query("UPDATE `user` SET device_token = 'this-device' WHERE id = ?", [KHALED]);
    const dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
    const res = await api().post('/api/v1/me/password').set(oldHeaders).send({ currentPassword: 'Test@1234', newPassword: 'NewPass123' });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data).sort()).toEqual(['expiresAt', 'token']);
    expect(dispatch.mock.calls.flatMap(([items]) => items)).toContainEqual({ to: 'disconnect', userId: KHALED });
    dispatch.mockRestore();
    expect((await api().get('/api/v1/me').set(oldHeaders)).status).toBe(401);
    expect((await api().get('/api/v1/me').set(auth(res.body.data.token))).status).toBe(200);
    const login = p => api().post('/api/v1/auth/login').send({ phone: '0791000004', password: p });
    expect((await login('Test@1234')).status).toBe(401);
    expect((await login('NewPass123')).status).toBe(200);
    expect((await userRepo.findById(ctx.pool, KHALED)).device_token).toBe('this-device');
  });
});
