// Flow 11 (UC-23, UC-21): withdrawing the wallet and deleting the account, with the one-time code.
//  - A DRIVER can withdraw everything, Finance completes it, and the account can be deleted (the plate is released and the phone can register again).
//  - A PASSENGER must keep 1.00 JOD in a partial withdrawal (UC-21), but deletion needs an EMPTY wallet (UC-23). Owner decision F52: a withdrawal that empties the
//    whole available balance is allowed, so a passenger can close the wallet and delete the account.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, expectChecksClean, wallet, waitFor, SEC } = require('../helpers/e2e');

let s, finance;
const NAME = 'Layth Ahmad Ali Khalil';
beforeAll(async () => { s = await startStack(); finance = await adminLogin(s, 'finance'); });
afterAll(() => s.stop());

async function withdraw(user, amount) {
  return s.post(user.token, '/wallet/withdrawals', { amount, payoutName: NAME, payoutAlias: 'layth.cliq' });
}
async function askDeletionCode(user) {
  s.clock.advance(61 * SEC); // codes to the same phone are at least a minute apart, and the registration code was sent a moment ago
  const res = await s.post(user.token, '/me/deletion/otp', { password: user.password });
  expect(res.status).toBe(202);
  return s.otp.lastCode(user.phone);
}

test('a driver withdraws the whole balance: Finance sees the request with the name and alias, completes it, the wallet is empty and the driver is told', async () => {
  const driver = await becomeDriver(s, await registerUser(s, 'Layth Driver'), { plate: 'DEL-001' });
  await topUp(s, driver, 10);
  expect(await wallet(s, driver)).toMatchObject({ balance: '10.00', withdrawable: '10.00' }); // an approved driver may withdraw everything
  expect((await s.put(driver.token, '/me/device-token', { token: 'device-layth' })).status).toBe(204);

  const alerts = (await s.socket(finance)).events('admin:withdrawal_requested');
  const req = await withdraw(driver, '10.00');
  expect(req.status).toBe(201);
  expect(await waitFor(() => alerts.length === 1)).toBe(true);
  expect(await wallet(s, driver)).toMatchObject({ balance: '10.00', held: '10.00', available: '0.00' }); // held until Finance sends the money

  const queue = (await s.get(finance, '/admin/finance/withdrawals')).body.data;
  expect(queue.find(w => w.id === req.body.data.id)).toMatchObject({ amount: '10.00', payoutName: NAME, payoutAlias: 'layth.cliq', user: { id: driver.id } });
  const done = await s.post(finance, `/admin/finance/withdrawals/${req.body.data.id}/complete`, {});
  expect(done.status).toBe(200);
  expect(await wallet(s, driver)).toMatchObject({ balance: '0.00', held: '0.00' });
  expect(await waitFor(() => s.push.sent.some(m => m.token === 'device-layth' && m.data.type === 'WITHDRAWAL_COMPLETED'))).toBe(true);
  await expectChecksClean(s);

  // deleting the account: the password, then the code sent to the phone
  expect((await s.post(driver.token, '/me/deletion/otp', { password: 'Wrong1234' })).body.error.code).toBe('INVALID_PASSWORD');
  expect(s.otp.sent.filter(m => m.phone === driver.phone)).toHaveLength(1); // a wrong password sends no code
  const code = await askDeletionCode(driver);
  const wrong = await s.del(driver.token, '/me', { code: code === '00000' ? '11111' : '00000' });
  expect([wrong.status, wrong.body.error.code]).toEqual([422, 'OTP_INVALID_OR_EXPIRED']);
  const deleted = await s.del(driver.token, '/me', { code });
  expect(deleted.status).toBe(204);

  expect((await s.get(driver.token, '/me')).status).toBe(401); // the session is gone
  expect((await s.post(null, '/auth/login', { phone: driver.local, password: driver.password })).body.error.code).toBe('INVALID_CREDENTIALS');
  const row = (await s.pool.query('SELECT full_name, phone, status, photo_path FROM `user` WHERE id = ?', [driver.id]))[0][0];
  expect(row).toMatchObject({ status: 'deleted', photo_path: null });
  expect(row.full_name).not.toBe('Layth Driver'); // the personal data is gone, the records stay anonymised
  expect(row.phone).not.toBe(driver.phone);

  // the phone can register again, once the one-minute wait between codes has passed; the plate is free for somebody else
  const tooSoon = await s.post(null, '/auth/register', { fullName: 'Layth Again', phone: driver.local, password: 'Passw0rd1' });
  expect([tooSoon.status, tooSoon.body.error.code]).toEqual([429, 'OTP_RESEND_TOO_SOON']);
  s.clock.advance(61 * SEC);
  const again = await registerUser(s, 'Layth Again', driver.local, 'Passw0rd1');
  expect(again.id).not.toBe(driver.id);
  const plateUser = await registerUser(s, 'Plate Taker');
  await becomeDriver(s, plateUser, { plate: 'DEL-001' }); // the plate of the deleted driver was released (F12)
  await expectChecksClean(s);
});

test('a passenger cannot leave less than 1.00 by a partial withdrawal, but can empty the wallet (F52); then the account can be deleted', async () => {
  const passenger = await registerUser(s, 'Nora Passenger');
  await topUp(s, passenger, 10);
  expect(await wallet(s, passenger)).toMatchObject({ balance: '10.00', withdrawable: '9.00' });
  const tooMuch = await withdraw(passenger, '9.50');
  expect([tooMuch.status, tooMuch.body.error.code]).toEqual([422, 'MIN_BALANCE_MUST_REMAIN']); // a partial withdrawal keeps the 1.00
  expect((await withdraw(passenger, '10.50')).status).toBe(422); // more than the balance

  const req = await withdraw(passenger, '10.00'); // everything
  expect(req.status).toBe(201);
  expect((await s.post(finance, `/admin/finance/withdrawals/${req.body.data.id}/complete`, {})).status).toBe(200);
  expect(await wallet(s, passenger)).toMatchObject({ balance: '0.00', held: '0.00' });

  const code = await askDeletionCode(passenger);
  expect((await s.del(passenger.token, '/me', { code })).status).toBe(204);
  expect((await s.get(passenger.token, '/me')).status).toBe(401);
  await expectChecksClean(s);
});
