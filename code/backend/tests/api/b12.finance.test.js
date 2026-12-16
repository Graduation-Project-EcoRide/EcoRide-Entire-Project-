// Backend phase B12: the Finance admin: queues, approving and rejecting top-ups (debt recovery, unpaid bookings), withdrawals,
// reversals, the ledger search, and the payout of a banned user (UC-17, FR02, FR03, F9, F10).
const fs = require('fs');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const walletRepo = require('../../src/db/walletRepo');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SUPER = 1, SUPPORT = 2, FINANCE = 3, VERIFICATION = 4;
const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, RAMI = 6, DANA = 7;
const NAME = 'Dana Ahmad Said Fakhouri';

let ctx, dispatch, n = 0;
const api = () => request(ctx.app);
const fin = async () => ({ Authorization: `Bearer ${await ctx.adminToken(FINANCE)}` });
const get = async url => api().get(`/api/v1/admin/finance${url}`).set(await fin());
const post = async (url, body = {}) => api().post(`/api/v1/admin/finance${url}`).set(await fin()).send(body);
const ref = () => `F12-${Date.now()}-${++n}`;
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise(r => setTimeout(r, 10)); } return false; };
const bal = async id => (await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]))[0][0];
const row = async id => (await ctx.pool.query('SELECT * FROM wallet_transaction WHERE id = ?', [id]))[0][0];
const audit = async (action, targetId) => (await ctx.pool.query('SELECT * FROM audit_log WHERE action = ? AND target_id = ?', [action, targetId]))[0];
const sentItems = () => dispatch.mock.calls.flatMap(([items]) => items);
const notified = (userId, type) => sentItems().filter(i => i.to === 'user' && i.userId === userId && i.type === type);
const pendingTopup = (userId, amountCents = 500, cliqReference = ref()) =>
  walletRepo.submitTopup(ctx.pool, { userId, amountCents, cliqReference, cliqTransferAt: new Date(), proofPath: 'p.png' });
const pendingWithdrawal = async (userId, amountCents) => {
  const id = await walletRepo.requestWithdrawal(ctx.pool, { userId, amountCents, payoutName: NAME, payoutAlias: 'a@cliq', isApprovedDriver: false, now: new Date() });
  expect(id).not.toBeNull();
  return id;
};

beforeAll(async () => {
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => { dispatch.mockClear(); ctx.push.clear(); });

describe('only the Finance role', () => {
  test('support, verification and the super admin get 403 on every Finance route; each refusal is audited; no token is 401', async () => {
    const routes = [
      ['get', '/topups'], ['get', '/topups/34/proof'], ['post', '/topups/34/approve'], ['post', '/topups/34/reject'], ['get', '/withdrawals'],
      ['post', '/withdrawals/31/complete'], ['post', '/withdrawals/31/reject'], ['post', '/withdrawals/31/transfer-failed'], ['get', '/transactions'],
      ['post', '/transactions/12/reverse'], ['post', '/users/7/payout'],
    ];
    for (const admin of [SUPPORT, VERIFICATION, SUPER]) {
      const headers = { Authorization: `Bearer ${await ctx.adminToken(admin)}` };
      for (const [method, path] of routes) {
        const res = await api()[method](`/api/v1/admin/finance${path}`).set(headers).send({});
        expect([admin, path, res.status, res.body.error.code]).toEqual([admin, path, 403, 'FORBIDDEN']);
      }
    }
    expect((await ctx.pool.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'access_denied'"))[0][0].n).toBe(33);
    expect((await api().get('/api/v1/admin/finance/topups')).status).toBe(401);
    expect((await api().get('/api/v1/admin/finance/topups').set({ Authorization: `Bearer ${await ctx.userToken(KHALED)}` })).status).toBe(401);
    expect(await row(34)).toMatchObject({ status: 'pending' }); // nothing was decided
  });
});

describe('the queues', () => {
  test('top-ups: oldest first, with the user, the age, the overdue flag and the proof URL', async () => {
    const res = await get('/topups');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const t = res.body.data[0];
    expect(t).toMatchObject({
      id: 34, amount: '10.00', cliqReference: 'CQ-100009', overdue: true, proofUrl: '/api/v1/admin/finance/topups/34/proof',
      user: { id: KHALED, fullName: 'Khaled Mansour', phone: '+962791000004', balance: '16.30', held: '3.00' },
    });
    expect(t.ageMinutes).toBeGreaterThanOrEqual(300); // submitted 5 hours before the seed was loaded
    expect(t.ageMinutes).toBeLessThan(330);
    expect(JSON.stringify(res.body)).not.toMatch(/proof_path|proofs\//);
  });

  test('a top-up younger than 4 hours is not overdue; the queue is oldest first', async () => {
    const id = await pendingTopup(SARA, 300, 'Q-FRESH');
    const queue = (await get('/topups')).body.data;
    expect(queue.map(t => t.id)).toEqual([34, id]);
    expect(queue[1]).toMatchObject({ overdue: false, ageMinutes: expect.any(Number) });
    await post(`/topups/${id}/reject`, { reasonCode: 'PROOF_UNCLEAR' }); // clean up the queue for the next tests
  });

  test('withdrawals: the positive amount to send, the payout name and alias, the age', async () => {
    const res = await get('/withdrawals');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: 31, amount: '4.00', payoutName: 'Sara Khalil', payoutAlias: 'sara.k@cliq',
      user: { id: SARA, fullName: 'Sara Khalil', balance: '19.65', held: '6.00' },
    });
    expect(res.body.data[0].ageMinutes).toBeGreaterThanOrEqual(180);
  });
});

describe('approving a top-up', () => {
  test('the balance goes up, it is audited, the user is told, and a second approval is refused', async () => {
    await userRepo.setDeviceToken(ctx.pool, KHALED, 'khaled-device');
    const res = await post('/topups/34/approve');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ transactionId: 34, userId: KHALED, amount: '10.00', recovered: [], paidBookingIds: [], stoppedAtBookingId: null });
    expect(await bal(KHALED)).toEqual({ w: '26.30', h: '3.00' });
    expect(await row(34)).toMatchObject({ status: 'completed', processed_by: FINANCE });
    expect((await audit('approve_topup', 34))[0]).toMatchObject({ admin_id: FINANCE, target_type: 'wallet_transaction', reason: null });
    expect(await waitFor(() => ctx.push.sent.length === 1)).toBe(true);
    expect(ctx.push.sent[0]).toMatchObject({ token: 'khaled-device', data: { type: 'TOPUP_APPROVED', amount: '10.00' } });
    expect(ctx.push.sent[0].body).toBe('Your top-up of 10.00 JOD was approved · تمت الموافقة على شحن 10.00 دينار');

    const again = await post('/topups/34/approve');
    expect([again.status, again.body.error.code]).toEqual([409, 'NOT_PENDING']);
    expect(await bal(KHALED)).toEqual({ w: '26.30', h: '3.00' });
    expect((await post('/topups/99999/approve')).status).toBe(404);
    expect((await post('/topups/31/approve')).status).toBe(404); // 31 is a withdrawal, not a top-up
    await checksClean(ctx.pool, expect);
  });

  test('it pays the user\'s unpaid wallet bookings, oldest first, and tells both sides', async () => {
    const id = await pendingTopup(RAMI, 500); // Rami has 1.00, 1.00 held, and booking 15 (fare 1.45) unpaid
    const res = await post(`/topups/${id}/approve`);
    expect(res.body.data).toMatchObject({ userId: RAMI, amount: '5.00', recovered: [], paidBookingIds: [15], stoppedAtBookingId: null });
    const [[b]] = await ctx.pool.query('SELECT payment_status FROM booking WHERE id = 15');
    expect(b.payment_status).toBe('paid');
    expect(await bal(RAMI)).toEqual({ w: '4.55', h: '0.00' }); // 1.00 + 5.00 - 1.45, hold released
    expect((await bal(OMAR)).w).toBe('12.35'); // the driver got 1.45
    const params = { bookingId: 15, fare: '1.45' };
    expect(notified(RAMI, 'FARE_PAID')[0].params).toEqual(params);
    expect(notified(OMAR, 'FARE_PAID')[0].params).toEqual(params);
    expect(sentItems()).toContainEqual({ to: 'room', room: `user:${RAMI}`, event: 'booking:updated', payload: { bookingId: 15, status: 'completed', paymentStatus: 'paid' } });
    await checksClean(ctx.pool, expect);
  });

  test('it settles a negative balance first: the driver of the defaulted booking is paid (debt recovery)', async () => {
    const id = await pendingTopup(DANA, 500); // Dana owes 0.10 on defaulted booking 16
    const res = await post(`/topups/${id}/approve`);
    expect(res.body.data.recovered).toEqual([{ bookingId: 16, driverId: OMAR, amount: '0.10' }]);
    expect(await bal(DANA)).toEqual({ w: '4.90', h: '0.00' });
    expect((await bal(OMAR)).w).toBe('12.45');
    expect(notified(OMAR, 'DEBT_RECOVERED')[0].params).toEqual({ amount: '0.10' });
    await checksClean(ctx.pool, expect);
  });
});

describe('paying out a banned user (F9)', () => {
  const payout = (userId, body = {}) => post(`/users/${userId}/payout`, { payoutName: NAME, payoutAlias: 'dana.f@cliq', reason: 'Balance paid out after the ban', ...body });

  test('the whole balance goes out as a completed withdrawal, audited; then there is nothing left to pay', async () => {
    const res = await payout(DANA);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ amount: '4.90' });
    expect(await bal(DANA)).toEqual({ w: '0.00', h: '0.00' });
    expect(await row(res.body.data.transactionId)).toMatchObject({
      user_id: DANA, type: 'withdrawal', amount: '-4.90', status: 'completed', processed_by: FINANCE, payout_name: NAME, payout_alias: 'dana.f@cliq', note: 'Balance paid out after the ban',
    });
    expect((await audit('banned_user_payout', DANA))[0]).toMatchObject({ admin_id: FINANCE, target_type: 'user', reason: 'Balance paid out after the ban' });
    const again = await payout(DANA);
    expect([again.status, again.body.error.code]).toEqual([409, 'PAYOUT_NOT_ALLOWED']);
    expect(again.body.error.details).toEqual({ status: 'banned', balance: '0.00', held: '0.00' });
    await checksClean(ctx.pool, expect);
  });

  test('only a banned user: an active or a suspended user is refused; an unknown user is 404; bad input is 422', async () => {
    const active = await payout(KHALED);
    expect([active.status, active.body.error.code, active.body.error.details.status]).toEqual([409, 'PAYOUT_NOT_ALLOWED', 'active']);
    expect((await payout(RAMI)).body.error.details.status).toBe('suspended');
    expect((await payout(99999)).status).toBe(404);
    for (const body of [{ payoutName: 'Dana Fakhouri' }, { payoutAlias: '' }, { reason: '' }, { extra: 1 }]) {
      expect([body, (await payout(DANA, body)).status]).toEqual([body, 422]);
    }
    expect(await bal(KHALED)).toEqual({ w: '26.30', h: '3.00' });
  });

  test('a banned user with money on hold cannot be paid out this way', async () => {
    await ctx.pool.query("UPDATE `user` SET status = 'banned' WHERE id = ?", [SARA]); // Sara has a balance and holds
    const res = await payout(SARA);
    expect([res.status, res.body.error.code, res.body.error.details.held]).toEqual([409, 'PAYOUT_NOT_ALLOWED', '6.00']);
    await ctx.pool.query("UPDATE `user` SET status = 'active' WHERE id = ?", [SARA]);
  });
});

describe('rejecting a top-up', () => {
  test('the reason code is required, OTHER needs a note, and nothing changes on bad input', async () => {
    const id = await pendingTopup(SARA, 300);
    for (const body of [{}, { reasonCode: 'NOPE' }, { reasonCode: 'OTHER' }, { reasonCode: 'OTHER', note: '  ' }, { reasonCode: 'AMOUNT_MISMATCH', note: 'x'.repeat(201) }, { reasonCode: 'AMOUNT_MISMATCH', extra: 1 }]) {
      expect([body, (await post(`/topups/${id}/reject`, body)).status]).toEqual([body, 422]);
    }
    expect((await row(id)).status).toBe('pending');
  });

  test('the note is stored as "CODE: note", the user is told, the same reference can be sent again, and it cannot be decided twice', async () => {
    await userRepo.setDeviceToken(ctx.pool, SARA, 'sara-device');
    const reference = ref();
    const id = await pendingTopup(SARA, 300, reference);
    const res = await post(`/topups/${id}/reject`, { reasonCode: 'AMOUNT_MISMATCH', note: 'sent 5' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ transactionId: id, status: 'rejected' });
    expect(await row(id)).toMatchObject({ status: 'rejected', note: 'AMOUNT_MISMATCH: sent 5', processed_by: FINANCE });
    expect((await audit('reject_topup', id))[0]).toMatchObject({ reason: 'AMOUNT_MISMATCH: sent 5' });
    expect((await bal(SARA)).w).toBe('19.65');
    expect(await waitFor(() => ctx.push.sent.length === 1)).toBe(true);
    expect(ctx.push.sent[0].data).toEqual({ type: 'TOPUP_REJECTED', reason: 'AMOUNT_MISMATCH: sent 5' });

    expect(await pendingTopup(SARA, 300, reference)).toBeGreaterThan(id); // O14: a rejected reference may be used again
    const twice = await post(`/topups/${id}/reject`, { reasonCode: 'PROOF_UNCLEAR' });
    expect([twice.status, twice.body.error.code]).toEqual([409, 'NOT_PENDING']);
    const code = await post('/topups/99999/reject', { reasonCode: 'PROOF_UNCLEAR' });
    expect(code.status).toBe(404);
  });

  test('a code without a note is stored as just the code', async () => {
    const id = await pendingTopup(SARA, 300);
    await post(`/topups/${id}/reject`, { reasonCode: 'REFERENCE_NOT_FOUND' });
    expect((await row(id)).note).toBe('REFERENCE_NOT_FOUND');
  });
});

describe('withdrawals', () => {
  test('complete: the balance and the hold go down, audited, the user is told; not twice; a top-up id is not a withdrawal', async () => {
    await userRepo.setDeviceToken(ctx.pool, SARA, 'sara-device');
    const res = await post('/withdrawals/31/complete');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ transactionId: 31, status: 'completed', amount: '4.00' });
    expect(await bal(SARA)).toEqual({ w: '15.65', h: '2.00' });
    expect(await row(31)).toMatchObject({ status: 'completed', processed_by: FINANCE });
    expect((await audit('complete_withdrawal', 31))).toHaveLength(1);
    expect(notified(SARA, 'WITHDRAWAL_COMPLETED')[0].params).toEqual({ amount: '4.00' });
    expect((await post('/withdrawals/31/complete')).body.error.code).toBe('NOT_PENDING');
    expect((await post('/withdrawals/34/complete')).status).toBe(404);
    await checksClean(ctx.pool, expect);
  });

  test('reject: the hold is released, the reason is stored and sent to the user', async () => {
    const id = await pendingWithdrawal(KHALED, 500);
    expect((await bal(KHALED)).h).toBe('8.00');
    expect((await post(`/withdrawals/${id}/reject`, {})).status).toBe(422); // a reason is required
    const res = await post(`/withdrawals/${id}/reject`, { reason: 'The CliQ name does not match the account holder' });
    expect(res.body.data).toEqual({ transactionId: id, status: 'rejected' });
    expect(await bal(KHALED)).toEqual({ w: '26.30', h: '3.00' });
    expect(await row(id)).toMatchObject({ status: 'rejected', note: 'The CliQ name does not match the account holder', processed_by: FINANCE });
    expect((await audit('reject_withdrawal', id))[0].reason).toBe('The CliQ name does not match the account holder');
    expect(notified(KHALED, 'WITHDRAWAL_REJECTED')[0].params).toEqual({ reason: 'The CliQ name does not match the account holder' });
    expect((await post(`/withdrawals/${id}/reject`, { reason: 'again' })).body.error.code).toBe('NOT_PENDING');
    await checksClean(ctx.pool, expect);
  });

  test('a failed CliQ transfer is only logged: it stays pending and held, and Finance can retry and complete it', async () => {
    const id = await pendingWithdrawal(KHALED, 300);
    const failed = await post(`/withdrawals/${id}/transfer-failed`, { reason: 'The bank declined the transfer' });
    expect(failed.body.data).toEqual({ transactionId: id, status: 'pending' });
    expect((await row(id)).status).toBe('pending');
    expect((await bal(KHALED)).h).toBe('6.00');
    expect((await audit('withdrawal_transfer_failed', id))[0].reason).toBe('The bank declined the transfer');
    expect(sentItems().filter(i => i.to === 'user')).toHaveLength(0); // the user is not bothered
    expect((await post(`/withdrawals/${id}/complete`)).status).toBe(200); // the retry worked
    expect((await post(`/withdrawals/${id}/transfer-failed`, { reason: 'late' })).body.error.code).toBe('NOT_PENDING');
    expect(await bal(KHALED)).toEqual({ w: '23.30', h: '3.00' });
    await checksClean(ctx.pool, expect);
  });
});

describe('reversals', () => {
  test('a completed row is reversed once: a new row with the opposite amount, audited; the original stays', async () => {
    const res = await post('/transactions/12/reverse', { reason: 'The commission was charged by mistake' });
    expect(res.status).toBe(201);
    expect(await bal(LAYLA)).toEqual({ w: '12.75', h: '0.00' }); // the 0.10 commission is back
    expect(await row(res.body.data.reversalId)).toMatchObject({ type: 'reversal', amount: '0.10', reverses_id: 12, processed_by: FINANCE, note: 'The commission was charged by mistake', user_id: LAYLA });
    expect(await row(12)).toMatchObject({ type: 'commission', amount: '-0.10', status: 'completed' });
    expect((await audit('reverse_transaction', 12))[0]).toMatchObject({ admin_id: FINANCE, target_type: 'wallet_transaction', reason: 'The commission was charged by mistake' });

    const twice = await post('/transactions/12/reverse', { reason: 'again' });
    expect([twice.status, twice.body.error.code]).toEqual([409, 'ALREADY_REVERSED']);
    expect((await bal(LAYLA)).w).toBe('12.75');
    await checksClean(ctx.pool, expect);
  });

  test('a reversal cannot be reversed; a pending row is decided in its queue; unknown id is 404; a reason is required', async () => {
    const reversal = (await post('/transactions/20/reverse', { reason: 'x' }));
    expect([reversal.status, reversal.body.error.code]).toEqual([409, 'NOT_REVERSIBLE']); // seed row 20 is itself a reversal
    const pending = await pendingTopup(SARA, 300);
    expect((await post(`/transactions/${pending}/reverse`, { reason: 'x' })).body.error.code).toBe('NOT_REVERSIBLE');
    const rejected = (await ctx.pool.query("SELECT id FROM wallet_transaction WHERE status = 'rejected' LIMIT 1"))[0][0].id;
    expect((await post(`/transactions/${rejected}/reverse`, { reason: 'x' })).body.error.code).toBe('NOT_REVERSIBLE');
    expect((await post('/transactions/99999/reverse', { reason: 'x' })).status).toBe(404);
    expect((await post('/transactions/12/reverse', {})).status).toBe(422);
    expect((await post('/transactions/abc/reverse', { reason: 'x' })).status).toBe(422);
    await post(`/topups/${pending}/reject`, { reasonCode: 'PROOF_UNCLEAR' });
  });

  test('a compensation pair is reversed row by row and both users are restored', async () => {
    const a = await post('/transactions/16/reverse', { reason: 'Not a late cancellation' }); // driver 2 paid 1.00
    const b = await post('/transactions/17/reverse', { reason: 'Not a late cancellation' }); // passenger 3 received 1.00
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await bal(OMAR)).w).toBe('13.45'); // 12.45 + 1.00
    expect((await bal(SARA)).w).toBe('14.65'); // 15.65 - 1.00
    await checksClean(ctx.pool, expect);
  });
});

describe('proofs and the ledger search', () => {
  test('an uploaded proof can be opened by Finance; a seeded row without a file gives FILE_MISSING; other ids are 404', async () => {
    const stored = await ctx.deps.files.save({ kind: 'proofs', userId: KHALED, buffer: PNG, ext: 'png' });
    const id = await walletRepo.submitTopup(ctx.pool, { userId: KHALED, amountCents: 700, cliqReference: ref(), cliqTransferAt: new Date(), proofPath: stored });
    const res = await get(`/topups/${id}/proof`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/png/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(res.body).equals(PNG)).toBe(true);
    expect(fs.existsSync(`${ctx.deps.uploadDir}/${stored}`)).toBe(true);
    const seeded = await get('/topups/34/proof');
    expect([seeded.status, seeded.body.error.code]).toEqual([404, 'FILE_MISSING']);
    expect((await get('/topups/99999/proof')).status).toBe(404);
    expect((await get('/topups/31/proof')).status).toBe(404); // a withdrawal
    await post(`/topups/${id}/reject`, { reasonCode: 'PROOF_UNCLEAR' });
  });

  test('search by user, type, status and time; newest first; with the user and the reversal link; paged', async () => {
    const res = await get(`/transactions?userId=${KHALED}&type=topup`);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(4);
    expect(res.body.data.every(t => t.type === 'topup' && t.user.id === KHALED && t.user.fullName === 'Khaled Mansour')).toBe(true);
    const times = res.body.data.map(t => t.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(JSON.stringify(res.body)).not.toMatch(/proof_path|payout/);

    const rejected = await get('/transactions?status=rejected');
    expect(rejected.body.data.length).toBeGreaterThan(0);
    expect(rejected.body.data.every(t => t.status === 'rejected')).toBe(true);
    expect(rejected.body.data.find(t => t.id === 35)).toMatchObject({ note: 'Proof does not match the CliQ transfer', processedBy: FINANCE });

    const reversals = await get('/transactions?type=reversal');
    expect(reversals.body.data.find(t => t.reversesId === 12)).toMatchObject({ amount: '0.10', user: { id: LAYLA } });

    expect((await get('/transactions?from=2099-01-01T00:00:00Z')).body.data).toEqual([]);
    expect((await get('/transactions?to=2000-01-01T00:00:00Z')).body.data).toEqual([]);
    const p = await get('/transactions?pageSize=2');
    expect([p.body.data.length, p.body.meta]).toEqual([2, { page: 1, pageSize: 2, hasMore: true }]);
    for (const q of ['?type=gift', '?status=done', '?userId=abc', '?pageSize=500', '?from=yesterday', '?extra=1']) expect([q, (await get(`/transactions${q}`)).status]).toEqual([q, 422]);
  });
});

describe('after everything', () => {
  test('the six consistency checks still pass and every decision left an audit row', async () => {
    await checksClean(ctx.pool, expect);
    const [rows] = await ctx.pool.query("SELECT DISTINCT action FROM audit_log WHERE admin_id = ? AND created_at > ?", [FINANCE, new Date(Date.now() - 3600 * 1000)]);
    expect(rows.map(r => r.action).sort()).toEqual(['approve_topup', 'banned_user_payout', 'complete_withdrawal', 'reject_topup', 'reject_withdrawal', 'reverse_transaction', 'withdrawal_transfer_failed']);
  });
});
