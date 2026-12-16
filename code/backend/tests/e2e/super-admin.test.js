// Flow 12 (UC-26..28): the Super Admin creates an admin, roles are enforced and audited, a rate change affects new rides only, and a maintenance notice reaches the users.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, expectChecksClean, waitFor, HOUR } = require('../helpers/e2e');

let s, superAdmin, support;
beforeAll(async () => {
  s = await startStack();
  superAdmin = await adminLogin(s, 'super');
  support = await adminLogin(s, 'support');
});
afterAll(() => s.stop());

test('the Super Admin creates a new Finance admin who can sign in and work; a Support admin cannot reach the settings and the refusal is audited', async () => {
  const created = await s.post(superAdmin, '/admin/admins', { fullName: 'New Finance Person', username: 'finance2', password: 'Passw0rd1', role: 'finance' });
  expect(created.status).toBe(201);
  const finance2 = await adminLogin(s, 'finance2', 'Passw0rd1');
  expect((await s.get(finance2, '/admin/finance/withdrawals')).status).toBe(200);
  expect((await s.get(finance2, '/admin/settings')).status).toBe(403); // a Finance admin has no access to the settings

  expect((await s.post(support, '/admin/admins', { fullName: 'X Y', username: 'sneaky', password: 'Passw0rd1', role: 'super_admin' })).status).toBe(403);
  const denied = await s.get(support, '/admin/settings');
  expect(denied.status).toBe(403);
  const audit = (await s.get(superAdmin, '/admin/audit-log?pageSize=50')).body.data;
  expect(audit.map(a => a.action)).toEqual(expect.arrayContaining(['create_admin', 'access_denied']));
});

test('a changed rate applies to rides created afterwards; the older ride keeps its own copy; the public settings show the new value', async () => {
  const driver = await becomeDriver(s, await registerUser(s, 'Rate Driver'));
  await topUp(s, driver, 10);
  const before = await createRide(s, driver, { departIn: 3 * HOUR });
  const changed = await s.put(superAdmin, '/admin/settings/rate_per_km_electric', { value: '0.450', reason: 'Fuel price change' });
  expect(changed.status).toBe(200);
  const after = await createRide(s, driver, { departIn: 5 * HOUR });
  expect((await s.get(driver.token, `/rides/${before.id}`)).body.data.ratePerKm).toBe(before.ratePerKm);
  expect((await s.get(driver.token, `/rides/${after.id}`)).body.data.ratePerKm).toBe('0.450');
  expect(before.ratePerKm).not.toBe('0.450');
  const pub = await s.get(driver.token, '/settings/public');
  expect(pub.status).toBe(200);
  expect(JSON.stringify(pub.body.data)).toContain('0.450');
  await expectChecksClean(s);
});

test('a maintenance notice reaches a connected user live and by push, and every admin action shows in the audit log', async () => {
  const user = await registerUser(s, 'Notice Receiver');
  expect((await s.put(user.token, '/me/device-token', { token: 'device-notice' })).status).toBe(204);
  const sock = await s.socket(user.token);
  const got = sock.events('notification');
  const tooSoon = await s.post(superAdmin, '/admin/broadcasts', { message: 'Down soon', downtimeStartsAt: s.at(2 * HOUR).toISOString() });
  expect(tooSoon.status).toBe(422); // at least 24 hours of notice
  const res = await s.post(superAdmin, '/admin/broadcasts', { message: 'The service will be down for maintenance', downtimeStartsAt: s.at(30 * HOUR).toISOString() });
  expect(res.status).toBeLessThan(300);
  expect(await waitFor(() => got.some(n => n.type === 'MAINTENANCE'))).toBe(true);
  expect(await waitFor(() => s.push.sent.some(m => m.token === 'device-notice'))).toBe(true);

  const audit = (await s.get(superAdmin, '/admin/audit-log?pageSize=100')).body.data;
  expect(audit.map(a => a.action)).toEqual(expect.arrayContaining(['create_admin', 'update_setting']));
  expect(audit.length).toBeGreaterThanOrEqual(3);
});
