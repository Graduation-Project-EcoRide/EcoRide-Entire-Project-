// Flow 1 (UC-01, UC-02, UC-07, FR03): a new passenger registers, verifies the phone, logs in, adds a photo, submits a CliQ top-up with its proof; Finance sees it
// in the queue and approves it; the wallet shows the money and a push arrives. Everything over real HTTP and real sockets.
const { startStack, registerUser, adminLogin, expectChecksClean, wallet, PNG, waitFor, HOUR } = require('../helpers/e2e');

let s, user, token, finance, topup;
beforeAll(async () => { s = await startStack(); });
afterAll(() => s.stop());

const download = (path, bearer) => s.api.get(path).set('Authorization', `Bearer ${bearer}`).buffer(true).parse((res, cb) => {
  const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
});

test('registering sends a code over the (fake) WhatsApp, and the account works only after the code is verified', async () => {
  const reg = await s.post(null, '/auth/register', { fullName: 'Noor Salem', phone: '0788200001', password: 'Passw0rd1' });
  expect([reg.status, reg.body.data.otpSent]).toEqual([202, true]);
  expect(s.otp.sent.at(-1)).toMatchObject({ phone: '+962788200001', purpose: 'register' });
  expect(s.otp.sent.at(-1).code).toMatch(/^\d{5}$/);

  const early = await s.post(null, '/auth/login', { phone: '0788200001', password: 'Passw0rd1' });
  expect([early.status, early.body.error.code]).toEqual([403, 'ACCOUNT_NOT_VERIFIED']); // not before the phone is verified
  const wrong = await s.post(null, '/auth/register/verify', { phone: '0788200001', code: s.otp.sent.at(-1).code === '00000' ? '11111' : '00000' });
  expect([wrong.status, wrong.body.error.code]).toEqual([422, 'OTP_INVALID_OR_EXPIRED']);

  const verified = await s.post(null, '/auth/register/verify', { phone: '0788200001', code: s.otp.lastCode('+962788200001') });
  expect(verified.status).toBe(201);
  expect(verified.body.data.user).toMatchObject({ fullName: 'Noor Salem', phone: '+962788200001', status: 'active', driver: null, wallet: { balance: '0.00', held: '0.00', available: '0.00' } });
  user = { id: verified.body.data.user.id, token: verified.body.data.token };
});

test('logging in again with the password gives a working session; a wrong password does not', async () => {
  expect((await s.post(null, '/auth/login', { phone: '0788200001', password: 'Wrong1234' })).body.error.code).toBe('INVALID_CREDENTIALS');
  const login = await s.post(null, '/auth/login', { phone: '0788200001', password: 'Passw0rd1' });
  expect(login.status).toBe(200);
  token = login.body.data.token;
  const me = await s.get(token, '/me');
  expect(me.body.data).toMatchObject({ id: user.id, fullName: 'Noor Salem', lastMode: 'passenger' });
  expect((await s.get(null, '/me')).status).toBe(401);
});

test('a profile photo is uploaded, shown on the profile and downloadable with the token only', async () => {
  const put = await s.upload('put', token, '/me/photo', {}, { photo: PNG });
  expect(put.status).toBe(200);
  expect(put.body.data.photoUrl).toBe(`/api/v1/users/${user.id}/photo`);
  expect((await s.get(token, '/me')).body.data.photoUrl).toBe(`/api/v1/users/${user.id}/photo`);
  const file = await download(`/api/v1/users/${user.id}/photo`, token);
  expect([file.status, file.headers['content-type'], file.body.equals(PNG)]).toEqual([200, 'image/png', true]);
  expect((await s.api.get(`/api/v1/users/${user.id}/photo`)).status).toBe(401); // private: no token, no photo
});

test('a CliQ top-up with its proof reaches the Finance queue and a live alert; Finance approves; the wallet, a socket event and a push show it', async () => {
  expect((await s.put(token, '/me/device-token', { token: 'device-noor' })).status).toBe(204);
  finance = await adminLogin(s, 'finance');
  const financeSocket = await s.socket(finance);
  const alerts = financeSocket.events('admin:topup_submitted');
  const userSocket = await s.socket(token);
  const notifications = userSocket.events('notification');

  const sub = await s.upload('post', token, '/wallet/topups', { amount: '12.50', cliqReference: 'CLQ-ONBOARD-1', transferAt: new Date(s.clock.now().getTime() - HOUR).toISOString() }, { proof: PNG });
  expect(sub.status).toBe(201);
  topup = sub.body.data;
  expect(topup).toMatchObject({ type: 'topup', amount: '12.50', status: 'pending' });
  expect(await waitFor(() => alerts.length === 1)).toBe(true);
  expect(alerts[0]).toMatchObject({ transactionId: topup.id, userId: user.id, amount: '12.50' });

  expect((await wallet(s, { token })).balance).toBe('0.00'); // not before Finance decides
  const queue = await s.get(finance, '/admin/finance/topups');
  const entry = queue.body.data.find(t => t.id === topup.id);
  expect(entry).toMatchObject({ amount: '12.50', cliqReference: 'CLQ-ONBOARD-1', user: { id: user.id, fullName: 'Noor Salem' } });
  const proof = await download(entry.proofUrl, finance);
  expect([proof.status, proof.body.equals(PNG)]).toEqual([200, true]); // Finance can look at the screenshot

  const approved = await s.post(finance, `/admin/finance/topups/${topup.id}/approve`, {});
  expect(approved.status).toBe(200);
  expect(approved.body.data).toMatchObject({ amount: '12.50', userId: user.id });

  expect(await waitFor(() => s.push.sent.some(m => m.token === 'device-noor'))).toBe(true);
  const push = s.push.sent.find(m => m.token === 'device-noor');
  expect(push.data.type).toBe('TOPUP_APPROVED');
  expect(push.body).toMatch(/12\.50 JOD was approved · .*12\.50/); // English and Arabic in one message
  expect(await waitFor(() => notifications.some(n => n.type === 'TOPUP_APPROVED'))).toBe(true);

  expect(await wallet(s, { token })).toMatchObject({ balance: '12.50', held: '0.00', available: '12.50', withdrawable: '11.50', canRequestRides: true, canOfferRides: false });
  const ledger = await s.get(token, '/wallet/transactions');
  expect(ledger.body.data.map(t => [t.type, t.amount, t.status])).toEqual([['topup', '12.50', 'completed']]);
  expect((await s.get(finance, '/admin/finance/topups')).body.data.some(t => t.id === topup.id)).toBe(false); // the queue is empty again
  await expectChecksClean(s);
});

test('the same CliQ reference cannot be used again, and a new user starts with an empty wallet', async () => {
  const again = await s.upload('post', token, '/wallet/topups', { amount: '5.00', cliqReference: 'CLQ-ONBOARD-1', transferAt: new Date(s.clock.now().getTime() - HOUR).toISOString() }, { proof: PNG });
  expect([again.status, again.body.error.code]).toEqual([409, 'CLIQ_REFERENCE_USED']);
  const other = await registerUser(s, 'Other Person');
  expect((await wallet(s, other)).balance).toBe('0.00');
});
