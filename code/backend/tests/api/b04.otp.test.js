// Backend phase B4: the OTP service (limits, expiry, attempts, sender failures) and the transport config.
const bcrypt = require('bcrypt');
const config = require('../../src/config');
const { createPool } = require('../../src/db/pool');
const { createOtpService } = require('../../src/services/otpService');
const { createConsoleSender } = require('../../src/integrations/otp/console');
const { loadAppConfig } = require('../../src/config/app');
const { fakeOtpSender } = require('../fakes/otpSender');
const { rebuildTestDb } = require('../helpers/api');

const pool = createPool(config.db.testName);
const T0 = new Date('2026-12-01T10:00:00.000Z');
const at = (sec) => new Date(T0.getTime() + sec * 1000);
let n = 0;
const newPhone = () => '+96279000' + String(4000 + ++n).padStart(4, '0');

let sender, otp;
beforeEach(() => { sender = fakeOtpSender(); otp = createOtpService({ pool, otpSender: sender }); });
afterAll(async () => { await pool.end(); rebuildTestDb(); });

const rows = async phone => (await pool.query('SELECT * FROM otp_code WHERE phone = ? ORDER BY id', [phone]))[0];
const fails = (promise, code, details) => expect(promise).rejects.toMatchObject({ code, ...(details ? { details: expect.objectContaining(details) } : {}) });

describe('requesting a code', () => {
  test('sends one message with a 5-digit code; only its bcrypt hash is stored', async () => {
    const phone = newPhone();
    expect(await otp.request({ phone, purpose: 'register', now: T0 })).toEqual({ resendAfterSec: 60 });
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]).toMatchObject({ phone, purpose: 'register' });
    expect(sender.sent[0].code).toMatch(/^\d{5}$/);
    const [row] = await rows(phone);
    expect(row.code_hash).not.toBe(sender.sent[0].code);
    expect(row.code_hash).toHaveLength(60);
    expect(await bcrypt.compare(sender.sent[0].code, row.code_hash)).toBe(true);
    expect(row.expires_at.getTime() - row.created_at.getTime()).toBe(5 * 60 * 1000);
    expect(row.attempts).toBe(0);
  });

  test('parallel requests for one phone cannot all pass the limits: exactly one code is sent', async () => {
    const phone = newPhone();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => otp.request({ phone, purpose: 'register', now: T0 })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter(x => x.status === 'rejected')) expect(r.reason.code).toBe('OTP_RESEND_TOO_SOON');
    expect(sender.sent).toHaveLength(1);
    expect(await rows(phone)).toHaveLength(1);
  });

  test('a second request at +59 s is refused with retryAfterSec 1; at +60 s it works', async () => {
    const phone = newPhone();
    await otp.request({ phone, purpose: 'register', now: T0 });
    await fails(otp.request({ phone, purpose: 'register', now: at(59) }), 'OTP_RESEND_TOO_SOON', { retryAfterSec: 1 });
    await fails(otp.request({ phone, purpose: 'register', now: at(30) }), 'OTP_RESEND_TOO_SOON', { retryAfterSec: 30 });
    await otp.request({ phone, purpose: 'register', now: at(60) });
    expect(sender.sent).toHaveLength(2);
    expect(await rows(phone)).toHaveLength(2); // the refused attempts wrote nothing
  });

  test('three codes at 0, 60 and 120 s, then a fourth at 180 s -> OTP_LIMIT_15MIN', async () => {
    const phone = newPhone();
    for (const s of [0, 60, 120]) await otp.request({ phone, purpose: 'register', now: at(s) });
    await fails(otp.request({ phone, purpose: 'register', now: at(180) }), 'OTP_LIMIT_15MIN');
    await otp.request({ phone, purpose: 'register', now: at(15 * 60 + 1) }); // the first one is more than 15 minutes old
  });

  test('five codes 16 minutes apart, then a sixth within 24 hours -> OTP_LIMIT_DAY; allowed once the first is 24 h old', async () => {
    const phone = newPhone();
    for (let i = 0; i < 5; i++) await otp.request({ phone, purpose: 'password_reset', now: at(i * 16 * 60) });
    await fails(otp.request({ phone, purpose: 'password_reset', now: at(5 * 16 * 60) }), 'OTP_LIMIT_DAY');
    await fails(otp.request({ phone, purpose: 'register', now: at(24 * 3600) }), 'OTP_LIMIT_DAY'); // exactly 24 h: the first still counts, and the limit is across purposes
    await otp.request({ phone, purpose: 'register', now: at(24 * 3600 + 1) });
  });

  test('a sender that throws -> OTP_SEND_FAILED, and the row still exists and counts', async () => {
    const phone = newPhone();
    sender.failNext();
    await fails(otp.request({ phone, purpose: 'register', now: T0 }), 'OTP_SEND_FAILED');
    expect(await rows(phone)).toHaveLength(1);
    await fails(otp.request({ phone, purpose: 'register', now: at(10) }), 'OTP_RESEND_TOO_SOON');
  });

  test('an unknown purpose is a programming error', async () => {
    await expect(otp.request({ phone: newPhone(), purpose: 'nope', now: T0 })).rejects.toThrow(RangeError);
  });
});

describe('verifying a code', () => {
  const issue = async (phone, purpose = 'register', now = T0) => { await otp.request({ phone, purpose, now }); return sender.lastCode(phone); };

  test('the right code -> true and it is used up; the same code again is refused', async () => {
    const phone = newPhone();
    const code = await issue(phone);
    expect(await otp.verify({ phone, purpose: 'register', code, now: at(10) })).toBe(true);
    await fails(otp.verify({ phone, purpose: 'register', code, now: at(11) }), 'OTP_INVALID_OR_EXPIRED');
    const [row] = await rows(phone);
    expect(row.expires_at.getTime()).toBe(at(10).getTime()); // consumed = expired now (O3), not deleted
  });

  test('a code of another purpose or another phone does not match', async () => {
    const phone = newPhone();
    const code = await issue(phone, 'register');
    await fails(otp.verify({ phone, purpose: 'password_reset', code, now: at(5) }), 'OTP_INVALID_OR_EXPIRED');
    await fails(otp.verify({ phone: newPhone(), purpose: 'register', code, now: at(5) }), 'OTP_INVALID_OR_EXPIRED');
  });

  test('expires after 5 minutes (valid at exactly 5:00 minus 1 s, refused at 5:00)', async () => {
    const p1 = newPhone(), p2 = newPhone();
    const c1 = await issue(p1), c2 = await issue(p2);
    expect(await otp.verify({ phone: p1, purpose: 'register', code: c1, now: at(299) })).toBe(true);
    await fails(otp.verify({ phone: p2, purpose: 'register', code: c2, now: at(300) }), 'OTP_INVALID_OR_EXPIRED');
    await fails(otp.verify({ phone: p2, purpose: 'register', code: c2, now: at(301) }), 'OTP_INVALID_OR_EXPIRED');
  });

  test('wrong codes give attemptsLeft 4, 3, 2, 1; the 5th is OTP_TOO_MANY_ATTEMPTS and the code is dead', async () => {
    const phone = newPhone();
    const code = await issue(phone);
    const wrong = code === '00000' ? '11111' : '00000';
    for (const left of [4, 3, 2, 1]) await fails(otp.verify({ phone, purpose: 'register', code: wrong, now: at(5) }), 'OTP_INVALID_OR_EXPIRED', { attemptsLeft: left });
    await fails(otp.verify({ phone, purpose: 'register', code: wrong, now: at(6) }), 'OTP_TOO_MANY_ATTEMPTS');
    await fails(otp.verify({ phone, purpose: 'register', code, now: at(7) }), 'OTP_INVALID_OR_EXPIRED');
    expect((await rows(phone))[0].attempts).toBe(5);
  });

  test('regression: a used code cannot be reused within the same second, even with fractional times (DATETIME rounds)', async () => {
    const phone = newPhone();
    const code = await issue(phone);
    const t = ms => new Date(T0.getTime() + ms);
    expect(await otp.verify({ phone, purpose: 'register', code, now: t(700) })).toBe(true);
    await fails(otp.verify({ phone, purpose: 'register', code, now: t(900) }), 'OTP_INVALID_OR_EXPIRED');
    await fails(otp.verify({ phone, purpose: 'register', code, now: t(1300) }), 'OTP_INVALID_OR_EXPIRED');
  });

  test('a wrong code still leaves the right code usable', async () => {
    const phone = newPhone();
    const code = await issue(phone);
    await fails(otp.verify({ phone, purpose: 'register', code: code === '00000' ? '11111' : '00000', now: at(5) }), 'OTP_INVALID_OR_EXPIRED');
    expect(await otp.verify({ phone, purpose: 'register', code, now: at(6) })).toBe(true);
  });

  test('a used code still counts toward the 15-minute limit; a new code replaces the older one', async () => {
    const phone = newPhone();
    const first = await issue(phone, 'register', T0);
    await otp.verify({ phone, purpose: 'register', code: first, now: at(5) });
    await issue(phone, 'register', at(60));
    await issue(phone, 'register', at(120));
    await fails(otp.request({ phone, purpose: 'register', now: at(180) }), 'OTP_LIMIT_15MIN'); // 3 rows, one of them used
    // only the newest code works
    const phone2 = newPhone();
    const older = await issue(phone2, 'register', T0);
    const newer = await issue(phone2, 'register', at(60));
    if (older !== newer) await fails(otp.verify({ phone: phone2, purpose: 'register', code: older, now: at(70) }), 'OTP_INVALID_OR_EXPIRED');
    expect(await otp.verify({ phone: phone2, purpose: 'register', code: newer, now: at(71) })).toBe(true);
  });
});

describe('transport configuration', () => {
  const secrets = { JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), OSRM_URL: 'http://localhost:5000', NOMINATIM_URL: 'http://localhost:8080' };

  test('console is the development default; console in production is refused; whatsapp is not built yet', () => {
    expect(loadAppConfig(secrets).otpTransport).toBe('console');
    expect(() => loadAppConfig({ ...secrets, NODE_ENV: 'production', OTP_TRANSPORT: 'console' })).toThrow('OTP_TRANSPORT=console is not allowed in production');
    expect(() => loadAppConfig({ ...secrets, NODE_ENV: 'production' })).toThrow('not allowed in production');
    expect(() => loadAppConfig({ ...secrets, OTP_TRANSPORT: 'whatsapp' })).toThrow('WhatsApp sender not built yet (B27)');
    expect(() => loadAppConfig({ ...secrets, OTP_TRANSPORT: 'sms' })).toThrow('OTP_TRANSPORT');
  });

  test('the console sender prints the code in the server log', async () => {
    const lines = [];
    await createConsoleSender({ warn: m => lines.push(m) }).send({ phone: '+962791234567', code: '12345', purpose: 'register' });
    expect(lines).toEqual(['[OTP] +962791234567 register 12345']);
  });
});
