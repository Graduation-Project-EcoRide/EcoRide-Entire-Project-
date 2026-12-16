// Flow 8 (FR01, UC-18 1a): a driver's licence runs out. The daily check reminds the driver at 30 and 7 days; once the date has passed it suspends the driver role and
// cancels the upcoming ride with full refunds (the passenger role keeps working); a renewal is approved by Verification and the driver can offer rides again.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, expectChecksClean, wallet, waitFor, PNG, DAY, HOUR } = require('../helpers/e2e');

let s, driver, passenger, ride, booking, expiry, verification;
const utcDate = d => new Date(d).toISOString().slice(0, 10);

beforeAll(async () => {
  s = await startStack();
  expiry = utcDate(new Date(s.clock.now().getTime() + 30 * DAY)); // the driving licence expires in 30 days: the re-verification date
  driver = await becomeDriver(s, await registerUser(s, 'Nabil Driver'), { licenceExpiry: expiry });
  passenger = await registerUser(s, 'Hala Passenger');
  await topUp(s, driver, 10);
  await topUp(s, passenger, 10);
  verification = await adminLogin(s, 'verification');
  ride = await createRide(s, driver, { departIn: 3 * HOUR });
  booking = await findAndRequest(s, passenger, ride);
  await accept(s, driver, booking.id);
});
afterAll(() => s.stop());

test('the approval set the re-verification date to the licence expiry; 30 days before, the daily check sends the first reminder', async () => {
  expect((await s.get(driver.token, '/driver/profile')).body.data).toMatchObject({ status: 'approved', reverificationDate: expiry });
  const result = await s.runJob('reverificationSweep');
  expect(result.reminders.filter(r => r.driverId === driver.id).map(r => r.daysLeft)).toEqual([30]);
  const reminder = s.sentOf('REVERIFY_REMINDER', driver.id);
  expect(reminder).toHaveLength(1);
  expect(reminder[0].params).toEqual({ days: 30, date: expiry });
  expect(result.suspendedDriverIds).toEqual([]);
  expect((await s.get(driver.token, `/rides/${ride.id}`)).body.data.status).toBe('available');
});

test('7 days before, the second reminder; the driver is still approved and the ride is untouched', async () => {
  s.clock.set(new Date(new Date(`${expiry}T06:00:00Z`).getTime() - 7 * DAY));
  const result = await s.runJob('reverificationSweep');
  expect(result.reminders.filter(r => r.driverId === driver.id).map(r => r.daysLeft)).toEqual([7]);
  expect(s.sentOf('REVERIFY_REMINDER', driver.id).map(i => i.params.days)).toEqual([30, 7]);
  expect(result.suspendedDriverIds).toEqual([]);
});

test('the day after the date the role is suspended: the upcoming ride is cancelled with a full refund, everybody is told, the passenger role keeps working', async () => {
  s.clock.set(new Date(new Date(`${expiry}T06:00:00Z`).getTime() + DAY)); // the date has passed
  const verificationAlerts = (await s.socket(verification)).events('admin:verification_item');
  const result = await s.runJob('reverificationSweep');
  expect(result.suspendedDriverIds).toEqual([driver.id]);

  const cancelled = (await s.get(driver.token, `/rides/${ride.id}`)).body.data;
  expect(cancelled).toMatchObject({ status: 'cancelled', cancelledBy: 'system', cancelReason: 'driver_suspended' });
  expect(await wallet(s, passenger)).toMatchObject({ balance: '10.00', held: '0.00' }); // the deposit is back in full, no compensation
  expect(await wallet(s, driver)).toMatchObject({ balance: '10.00', held: '0.00' }); // and the driver pays nothing
  expect((await s.get(passenger.token, `/bookings/${booking.id}`)).body.data).toMatchObject({ status: 'cancelled', cancelledBy: 'system' });
  expect(s.sentOf('RIDE_CANCELLED_DRIVER_SUSPENDED', passenger.id)).toHaveLength(1);
  expect(s.sentOf('DRIVER_ROLE_SUSPENDED', driver.id)).toHaveLength(1);
  expect(await waitFor(() => verificationAlerts.length === 1)).toBe(true);
  expect(verificationAlerts[0]).toEqual({ driverId: driver.id, kind: 'renewal' });

  expect((await s.get(driver.token, '/driver/profile')).body.data.status).toBe('suspended');
  const refused = await s.post(driver.token, '/rides', { start: { address: 'a', lng: 35.85, lat: 31.95 }, end: { address: 'b', lng: 35.95, lat: 31.95 }, departureAt: s.at(3 * HOUR).toISOString(), seats: 2 });
  expect([refused.status, refused.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
  expect((await s.get(driver.token, '/me')).status).toBe(200); // the account itself still works: this was only the driver role
  expect((await s.runJob('reverificationSweep')).suspendedDriverIds).toEqual([]); // once only
  await expectChecksClean(s);
});

test('the driver sends renewed documents; Verification approves; the role is back and rides can be created again', async () => {
  const newExpiry = utcDate(new Date(s.clock.now().getTime() + 400 * DAY));
  const renewal = await s.upload('post', driver.token, '/driver/renewal', { drivingLicenceExpiry: newExpiry }, { drivingLicence: PNG });
  expect(renewal.status).toBe(201);
  const item = (await s.get(verification, '/admin/verification/items')).body.data.find(i => i.driverId === driver.id);
  expect(item).toMatchObject({ kind: 'renewal', driverStatus: 'suspended' });

  const approved = await s.post(verification, `/admin/verification/items/${driver.id}/approve`, {});
  expect(approved.status).toBe(200);
  expect(approved.body.data).toMatchObject({ kind: 'renewal', driverStatus: 'approved', reverificationDate: newExpiry }); // the earlier of the two licence dates: the renewed driving licence (the vehicle licence runs to 2031)
  expect(s.sentOf('RENEWAL_APPROVED', driver.id)).toHaveLength(1);
  expect((await s.get(driver.token, '/driver/profile')).body.data.status).toBe('approved');

  const again = await createRide(s, driver, { departIn: 3 * HOUR });
  expect(again).toMatchObject({ status: 'available' });
  await expectChecksClean(s);
});
