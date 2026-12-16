// Backend phase B11: the wallet view, the ledger, CliQ top-up requests (O14) and withdrawal requests (UC-21, NFR07).
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');
const EVENTS = require('../../src/sockets/events');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%fake\n');
const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5;
const NAME = 'Khaled Mansour Ali Haddad';

let ctx, dispatch, n = 0;
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const iso = ms => new Date(ctx.clock.now().getTime() + ms).toISOString();
const ref = () => `T11-${Date.now()}-${++n}`;
const proofFiles = id => { const dir = path.join(ctx.deps.uploadDir, 'proofs', String(id)); return fs.existsSync(dir) ? fs.readdirSync(dir) : []; };
const balances = async id => (await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]))[0][0];
const alerted = event => dispatch.mock.calls.flatMap(([items]) => items).filter(i => i.to === 'admins' && i.event === event);

async function topup(userId, fields = {}, proof = PNG) {
  const f = { amount: '10.00', cliqReference: ref(), transferAt: iso(-3600 * 1000), ...fields };
  let req = api().post('/api/v1/wallet/topups').set(await as(userId));
  for (const [k, v] of Object.entries(f)) if (v !== undefined) req = req.field(k, v);
  return proof ? req.attach('proof', proof, 'proof.bin') : req;
}
const withdraw = async (userId, body = {}) => api().post('/api/v1/wallet/withdrawals').set(await as(userId)).send({ amount: '1.00', payoutName: NAME, payoutAlias: 'khaled.m@cliq', ...body });

// A fresh active user with this completed ledger movement (cents), optionally an approved driver.
async function newUser(cents, { driver = false } = {}) {
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: 'Wallet User', phone: '+96279001' + String(1000 + ++n).padStart(4, '0'), passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: ref(), cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  if (cents < 0) await walletRepo.post(ctx.pool, { userId: id, type: 'compensation', amountCents: cents });
  if (driver) {
    await ctx.pool.query("INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')", [id, `W11-${n}`]);
  }
  return id;
}

beforeAll(async () => {
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => dispatch.mockClear());

describe('the wallet view', () => {
  test('a passenger: available is balance minus held; withdrawable also keeps the 1.00 deposit', async () => {
    const res = await api().get('/api/v1/wallet').set(await as(KHALED));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ balance: '16.30', held: '3.00', available: '13.30', withdrawable: '12.30', driverMinBalance: '5.00', isApprovedDriver: false, canOfferRides: false, canRequestRides: true });
    const nour = (await api().get('/api/v1/wallet').set(await as(NOUR))).body.data; // a driver applicant is not an approved driver
    expect([nour.available, nour.withdrawable, nour.isApprovedDriver]).toEqual(['8.00', '7.00', false]);
    expect((await api().get('/api/v1/wallet')).status).toBe(401);
  });

  test('an approved driver may withdraw everything available and can offer rides while the balance covers the minimum', async () => {
    const layla = (await api().get('/api/v1/wallet').set(await as(LAYLA))).body.data;
    expect(layla).toMatchObject({ balance: '12.65', available: '12.65', withdrawable: '12.65', isApprovedDriver: true, canOfferRides: true });
    const poor = await newUser(450, { driver: true });
    expect((await api().get('/api/v1/wallet').set(await as(poor))).body.data).toMatchObject({ available: '4.50', isApprovedDriver: true, canOfferRides: false, canRequestRides: true });
  });

  test('a negative balance: nothing to withdraw, no requests', async () => {
    const id = await newUser(-300);
    expect((await api().get('/api/v1/wallet').set(await as(id))).body.data).toMatchObject({ balance: '-3.00', available: '-3.00', withdrawable: '0.00', canRequestRides: false, canOfferRides: false });
  });

  test('less than 1.00 available: cannot request rides', async () => {
    const id = await newUser(90);
    expect((await api().get('/api/v1/wallet').set(await as(id))).body.data).toMatchObject({ available: '0.90', canRequestRides: false, withdrawable: '0.00' });
  });
});

describe('the ledger', () => {
  test('newest first, with the rejection note, and it pages', async () => {
    const res = await api().get('/api/v1/wallet/transactions').set(await as(KHALED));
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ id: 34, type: 'topup', status: 'pending', amount: '10.00', cliqReference: 'CQ-100009' });
    const rejected = res.body.data.find(t => t.id === 35);
    expect(rejected).toMatchObject({ type: 'topup', status: 'rejected', note: 'Proof does not match the CliQ transfer', amount: '5.00' });
    const fare = res.body.data.find(t => t.id === 10);
    expect(fare).toMatchObject({ type: 'fare', amount: '-0.40', rideId: 1, bookingId: 2, status: 'completed' });
    expect(JSON.stringify(res.body)).not.toMatch(/proof_path|processed_by|payout/);
    const times = res.body.data.map(t => t.createdAt);
    expect([...times].sort().reverse()).toEqual(times);

    const p1 = await api().get('/api/v1/wallet/transactions?pageSize=3').set(await as(KHALED));
    expect([p1.body.data.length, p1.body.meta]).toEqual([3, { page: 1, pageSize: 3, hasMore: true }]);
    const p2 = await api().get('/api/v1/wallet/transactions?pageSize=3&page=2').set(await as(KHALED));
    expect(p2.body.data.map(t => t.id)).not.toContain(p1.body.data[0].id);
    expect((await api().get('/api/v1/wallet/transactions?pageSize=0').set(await as(KHALED))).status).toBe(422);
  });

  test('a user sees only their own rows', async () => {
    const res = await api().get('/api/v1/wallet/transactions?pageSize=100').set(await as(SARA));
    expect(res.body.data.map(t => t.id).sort((a, b) => a - b)).toEqual([3, 8, 17, 31].map(Number).sort((a, b) => a - b));
  });
});

describe('top-up requests (FR03, O14)', () => {
  test('a new reference: 201 pending, the balance is unchanged, the proof is stored privately, Finance is alerted', async () => {
    const before = await balances(KHALED);
    const reference = ref();
    const res = await topup(KHALED, { amount: '10', cliqReference: reference });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ type: 'topup', status: 'pending', amount: '10.00', cliqReference: reference, rideId: null });
    expect(await balances(KHALED)).toEqual(before);
    const [[row]] = await ctx.pool.query('SELECT proof_path, cliq_transfer_at FROM wallet_transaction WHERE id = ?', [res.body.data.id]);
    expect(row.proof_path).toMatch(/^proofs\/4\/[0-9a-f-]{36}\.png$/);
    expect(fs.existsSync(path.join(ctx.deps.uploadDir, ...row.proof_path.split('/')))).toBe(true);
    expect(alerted(EVENTS.ADMIN_TOPUP)).toEqual([{ to: 'admins', roles: ['finance'], event: EVENTS.ADMIN_TOPUP, payload: { transactionId: res.body.data.id, userId: KHALED, amount: '10.00' } }]);
  });

  test('a reference that is pending or approved -> 409, nothing is stored and no file is left; a rejected one is accepted again (O14)', async () => {
    const files = proofFiles(KHALED).length;
    const pending = await topup(KHALED, { cliqReference: 'CQ-100009' }); // Khaled's own pending top-up
    expect([pending.status, pending.body.error.code]).toEqual([409, 'CLIQ_REFERENCE_USED']);
    const approved = await topup(SARA, { cliqReference: 'CQ-100001' }); // approved, someone else's
    expect([approved.status, approved.body.error.code]).toEqual([409, 'CLIQ_REFERENCE_USED']);
    expect(proofFiles(KHALED).length).toBe(files);
    expect(proofFiles(SARA)).toEqual([]);
    expect((await ctx.pool.query("SELECT id FROM wallet_transaction WHERE cliq_reference = 'CQ-100001'"))[0]).toHaveLength(1);

    const again = await topup(KHALED, { cliqReference: 'CQ-100010', amount: '5.00' }); // rejected earlier with a note
    expect(again.status).toBe(201);
    const [rows] = await ctx.pool.query("SELECT status FROM wallet_transaction WHERE cliq_reference = 'CQ-100010' ORDER BY id");
    expect(rows.map(r => r.status)).toEqual(['rejected', 'pending']);
    const third = await topup(SARA, { cliqReference: 'CQ-100010' }); // now the new one holds it
    expect(third.status).toBe(409);
  });

  test('two requests with the same new reference at once: exactly one wins', async () => {
    const reference = ref();
    const results = await Promise.all([topup(KHALED, { cliqReference: reference }), topup(SARA, { cliqReference: reference })]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  });

  test('validation: future transfer time, amount limits, reference format, missing or wrong proof', async () => {
    const check = async (res, status, code) => expect([res.status, res.body.error.code]).toEqual([status, code]);
    await check(await topup(KHALED, { transferAt: iso(120 * 1000) }), 422, 'TRANSFER_TIME_IN_FUTURE');
    await check(await topup(KHALED, { amount: '0.50' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { amount: '0.99' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { amount: '501.00' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { amount: '10.005' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { amount: 'ten' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { cliqReference: 'bad ref!' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { cliqReference: 'x'.repeat(51) }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { transferAt: 'yesterday' }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, { cliqReference: undefined }), 422, 'VALIDATION_FAILED');
    await check(await topup(KHALED, {}, null), 422, 'FILE_REQUIRED');
    await check(await topup(KHALED, {}, PDF), 415, 'UNSUPPORTED_FILE_TYPE'); // the screenshot must be an image
    expect((await topup(KHALED, { amount: '1.00' })).status).toBe(201); // the lower limit itself is fine
    expect((await topup(KHALED, { amount: '500.00' })).status).toBe(201); // and the upper limit
    expect((await topup(KHALED, { transferAt: iso(0) })).status).toBe(201); // "now" is not the future
  });
});

describe('withdrawal requests (UC-21)', () => {
  test('a passenger must leave 1.00: too much -> AMOUNT_EXCEEDS_WITHDRAWABLE, into the last 1.00 -> MIN_BALANCE_MUST_REMAIN; nothing is held', async () => {
    const before = await balances(SARA); // balance 19.65, held 6.00, available 13.65
    const min = await withdraw(SARA, { amount: '13.50' });
    expect([min.status, min.body.error.code, min.body.error.message]).toEqual([422, 'MIN_BALANCE_MUST_REMAIN', 'A minimum balance of 1 JOD must remain in your wallet. To take everything out, withdraw the whole available balance.']);
    expect(min.body.error.details).toEqual({ withdrawable: '12.65', available: '13.65' });
    const over = await withdraw(SARA, { amount: '20.00' });
    expect([over.status, over.body.error.code, over.body.error.details]).toEqual([422, 'AMOUNT_EXCEEDS_WITHDRAWABLE', { withdrawable: '12.65' }]);
    expect(await balances(SARA)).toEqual(before);
    expect(alerted(EVENTS.ADMIN_WITHDRAWAL)).toHaveLength(0);
  });

  test('the full withdrawable amount: 201 pending, the amount is held, Finance is alerted; then nothing more can be withdrawn', async () => {
    const res = await withdraw(SARA, { amount: '12.65' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ type: 'withdrawal', status: 'pending', amount: '-12.65', warning: null });
    expect(await balances(SARA)).toEqual({ w: '19.65', h: '18.65' }); // 6.00 + 12.65 held
    const [[row]] = await ctx.pool.query('SELECT payout_name, payout_alias, status FROM wallet_transaction WHERE id = ?', [res.body.data.id]);
    expect(row).toEqual({ payout_name: NAME, payout_alias: 'khaled.m@cliq', status: 'pending' });
    expect(alerted(EVENTS.ADMIN_WITHDRAWAL)).toEqual([{ to: 'admins', roles: ['finance'], event: EVENTS.ADMIN_WITHDRAWAL, payload: { transactionId: res.body.data.id, userId: SARA, amount: '12.65' } }]);
    const wallet = (await api().get('/api/v1/wallet').set(await as(SARA))).body.data;
    expect([wallet.available, wallet.withdrawable]).toEqual(['1.00', '0.00']);
    const more = await withdraw(SARA, { amount: '0.01' });
    expect([more.status, more.body.error.code]).toEqual([422, 'MIN_BALANCE_MUST_REMAIN']);
    // F52: emptying the whole available balance (the last 1.00) is allowed, so a passenger can close the wallet and delete the account
    const rest = await withdraw(SARA, { amount: '1.00' });
    expect(rest.status).toBe(201);
    expect(await balances(SARA)).toEqual({ w: '19.65', h: '19.65' });
    await checksClean(ctx.pool, expect);
  });

  test('a driver may withdraw everything; a warning appears when what is left is under the driver minimum', async () => {
    const low = await withdraw(LAYLA, { amount: '8.00' }); // 12.65 - 8.00 = 4.65 < 5.00
    expect([low.status, low.body.data.warning]).toEqual([201, 'BELOW_DRIVER_MINIMUM']);
    const fine = await withdraw(OMAR, { amount: '5.00' }); // 10.90 - 5.00 = 5.90
    expect([fine.status, fine.body.data.warning]).toEqual([201, null]);
    const all = await newUser(700, { driver: true });
    const res = await withdraw(all, { amount: '7.00' }); // a driver can empty the wallet
    expect([res.status, res.body.data.warning]).toEqual([201, 'BELOW_DRIVER_MINIMUM']);
    expect((await withdraw(all, { amount: '0.01' })).body.error.code).toBe('AMOUNT_EXCEEDS_WITHDRAWABLE');
    await checksClean(ctx.pool, expect);
  });

  test('a negative balance cannot withdraw', async () => {
    const id = await newUser(-300);
    const res = await withdraw(id, { amount: '1.00' });
    expect([res.status, res.body.error.code]).toEqual([422, 'NEGATIVE_BALANCE']);
  });

  test('invalid input: amount, payout name (four names) and alias', async () => {
    const id = await newUser(2000);
    for (const body of [{ amount: '0' }, { amount: '0.00' }, { amount: '-1' }, { amount: '1.005' }, { amount: 'x' }, { payoutName: 'Khaled Mansour Ali' }, { payoutName: '' },
      { payoutName: 'A B C D'.padEnd(151, 'x') }, { payoutAlias: '' }, { payoutAlias: 'x'.repeat(51) }, { extra: 1 }]) {
      const res = await withdraw(id, body);
      expect([body, res.status, res.body.error.code]).toEqual([body, 422, 'VALIDATION_FAILED']);
    }
    expect((await balances(id)).h).toBe('0.00');
    expect((await withdraw(id, { amount: '19.00', payoutName: '  Khaled   Mansour Ali  Haddad ' })).status).toBe(201); // extra spaces are fine
  });

  test('three withdrawals at once with room for two: exactly two succeed (NFR07)', async () => {
    const id = await newUser(1000, { driver: true });
    const headers = await as(id);
    const results = await Promise.all([1, 2, 3].map(() => api().post('/api/v1/wallet/withdrawals').set(headers).send({ amount: '4.00', payoutName: NAME, payoutAlias: 'a@cliq' })));
    expect(results.map(r => r.status).sort()).toEqual([201, 201, 422]);
    expect(results.find(r => r.status === 422).body.error.code).toBe('AMOUNT_EXCEEDS_WITHDRAWABLE');
    expect(await balances(id)).toEqual({ w: '10.00', h: '8.00' });
    await checksClean(ctx.pool, expect);
  });

  test('every wallet endpoint needs a signed-in user', async () => {
    for (const [method, url] of [['get', '/api/v1/wallet'], ['get', '/api/v1/wallet/transactions'], ['post', '/api/v1/wallet/topups'], ['post', '/api/v1/wallet/withdrawals']]) {
      expect([url, (await api()[method](url)).status]).toEqual([url, 401]);
    }
  });
});

describe('after everything', () => {
  test('the six consistency checks still pass', async () => { await checksClean(ctx.pool, expect); });
});
