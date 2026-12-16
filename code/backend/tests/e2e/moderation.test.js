// Flow 9 (UC-16, FR02): Support bans a driver who has an upcoming ride (the passengers are refunded, the driver is locked out), Finance pays out the banned driver's
// balance, and Support force-cancels a ride that is in progress (everybody on it is refunded, nothing is charged).
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, startRide, boardPassenger, expectChecksClean, wallet, HOUR } = require('../helpers/e2e');

let s, support, finance, superAdmin, d1, p1, p2;
beforeAll(async () => {
  s = await startStack();
  [support, finance, superAdmin] = [await adminLogin(s, 'support'), await adminLogin(s, 'finance'), await adminLogin(s, 'super')];
});
afterAll(() => s.stop());

test('Support bans a driver with an upcoming ride: it is cancelled by the system, both passengers get their deposits back, the driver is locked out for good', async () => {
  d1 = await becomeDriver(s, await registerUser(s, 'Ghassan Driver'));
  [p1, p2] = [await registerUser(s, 'Passenger One'), await registerUser(s, 'Passenger Two')];
  for (const u of [d1, p1, p2]) await topUp(s, u, 10);
  const ride = await createRide(s, d1, { departIn: 3 * HOUR });
  const accepted = await findAndRequest(s, p1, ride), pending = await findAndRequest(s, p2, ride);
  await accept(s, d1, accepted.id);
  expect(await wallet(s, p2)).toMatchObject({ held: '1.00' });

  const found = await s.get(support, `/admin/users?q=${encodeURIComponent(d1.phone)}`);
  expect(found.body.data.map(u => u.id)).toEqual([d1.id]); // Support finds the driver by phone
  const ban = await s.post(support, `/admin/users/${d1.id}/ban`, { reason: 'Several reports of dangerous driving' });
  expect(ban.status).toBe(200);
  expect(ban.body.data).toMatchObject({ cancelledRideIds: [ride.id], cancelledBookingIds: [accepted.id, pending.id], user: { status: 'banned' } });

  expect((await s.get(p1.token, `/bookings/${accepted.id}`)).body.data).toMatchObject({ status: 'cancelled', cancelledBy: 'system' });
  expect(await wallet(s, p1)).toMatchObject({ balance: '10.00', held: '0.00' }); // no compensation, nothing charged
  expect(await wallet(s, p2)).toMatchObject({ balance: '10.00', held: '0.00' });
  expect(s.sentOf('RIDE_CANCELLED_DRIVER_SUSPENDED').map(i => i.userId).sort()).toEqual([p1.id, p2.id].sort());
  expect(s.sentOf('ACCOUNT_BANNED', d1.id)).toHaveLength(1);

  expect((await s.get(d1.token, '/me')).status).toBe(401); // every older session ended at once
  const login = await s.post(null, '/auth/login', { phone: d1.local, password: d1.password });
  expect([login.status, login.body.error.code]).toEqual([403, 'ACCOUNT_BANNED']);
  expect((await s.post(support, `/admin/users/${d1.id}/reinstate`, { reason: 'changed my mind' })).body.error.code).toBe('BAN_IS_PERMANENT');
  await expectChecksClean(s);
});

test('Finance pays out the banned driver\'s whole balance (the wallet was frozen); a second payout has nothing to pay', async () => {
  const detail = (await s.get(support, `/admin/users/${d1.id}`)).body.data;
  expect(detail.user).toMatchObject({ status: 'banned', wallet: { balance: '10.00', held: '0.00' } });
  const payout = await s.post(finance, `/admin/finance/users/${d1.id}/payout`, { payoutName: 'Ghassan Ahmad Ali Haddad', payoutAlias: 'ghassan.cliq', reason: 'Balance of a banned account' });
  expect(payout.status).toBe(201);
  expect(payout.body.data.amount).toBe('10.00');
  expect((await s.get(support, `/admin/users/${d1.id}`)).body.data.user.wallet.balance).toBe('0.00');
  expect((await s.post(finance, `/admin/finance/users/${d1.id}/payout`, { payoutName: 'Ghassan Ahmad Ali Haddad', payoutAlias: 'ghassan.cliq', reason: 'again' })).body.error.code).toBe('PAYOUT_NOT_ALLOWED');
  await expectChecksClean(s);
});

test('Support force-cancels a ride that is in progress: the passenger on board and the one who never boarded are refunded, nothing is charged, the driver is told', async () => {
  const d2 = await becomeDriver(s, await registerUser(s, 'Hamza Driver'));
  const [p3, p4] = [await registerUser(s, 'Passenger Three'), await registerUser(s, 'Passenger Four')];
  for (const u of [d2, p3, p4]) await topUp(s, u, 10);
  const ride = await createRide(s, d2, { departIn: 3 * HOUR });
  const onBoard = await findAndRequest(s, p3, ride), waiting = await findAndRequest(s, p4, ride);
  await accept(s, d2, onBoard.id);
  await accept(s, d2, waiting.id);
  await startRide(s, d2, ride);
  await boardPassenger(s, d2, onBoard.id);

  const view = (await s.get(support, `/admin/rides/${ride.id}`)).body.data;
  expect(view.ride.status).toBe('in_progress');
  expect(view.bookings.map(b => [b.id, b.status])).toEqual([[onBoard.id, 'on_board'], [waiting.id, 'accepted']]);

  const d2Before = await wallet(s, d2);
  const cancel = await s.post(support, `/admin/rides/${ride.id}/force-cancel`, { reason: 'Safety report: the car is being stopped' });
  expect(cancel.status).toBe(200);
  expect(cancel.body.data).toMatchObject({ cancelledBookingIds: [onBoard.id, waiting.id], ride: { status: 'cancelled', cancelledBy: 'support' } });
  for (const u of [p3, p4]) expect(await wallet(s, u)).toMatchObject({ balance: '10.00', held: '0.00' });
  expect(await wallet(s, d2)).toEqual(d2Before); // no commission, no compensation, not a late cancellation
  const ledger = await s.pool.query("SELECT id FROM wallet_transaction WHERE ride_id = ? AND type IN ('fare','commission','compensation','deposit_forfeit')", [ride.id]);
  expect(ledger[0]).toEqual([]);
  expect(s.sentOf('RIDE_CANCELLED_BY_SUPPORT').map(i => i.userId).sort()).toEqual([d2.id, p3.id, p4.id].sort());
  expect(s.deps.tracker.kmFor(ride.id)).toBeNull();
  expect((await s.get(p3.token, `/rides/${ride.id}/location`)).body.error.code).toBe('FORBIDDEN'); // no longer following a ride they are not on
  const flags = await s.pool.query("SELECT id FROM support_ticket WHERE user_id = ? AND category = 'system_review'", [d2.id]);
  expect(flags[0]).toEqual([]);

  const audit = (await s.get(superAdmin, '/admin/audit-log?pageSize=50')).body.data;
  expect(audit.map(a => a.action)).toEqual(expect.arrayContaining(['ban_user', 'banned_user_payout', 'force_cancel_ride']));
  await expectChecksClean(s);
});
