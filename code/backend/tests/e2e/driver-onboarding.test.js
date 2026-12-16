// Flow 2 (UC-15, UC-18, UC-12, FR13): a user applies to become a driver; the Verification admin sees the item and approves it; the user switches to driver mode;
// with 4.00 JOD available a ride is refused, after one more JOD (5.00, the driver minimum) it is created.
const { startStack, registerUser, adminLogin, topUp, expectChecksClean, wallet, createRide, PNG, PDF, JPEG, waitFor, HOUR } = require('../helpers/e2e');

let s, user, verification;
beforeAll(async () => { s = await startStack(); });
afterAll(() => s.stop());

const FIELDS = { plateNumber: '55-98765', vehicleModel: 'Kia EV6', vehicleColor: 'Green', vehicleType: 'electric', seatCapacity: '4', drivingLicenceExpiry: '2031-05-01', vehicleLicenceExpiry: '2031-06-01', acceptTerms: 'true' };

test('before the application there is no driver role: driver mode and ride creation are refused', async () => {
  user = await registerUser(s, 'Rami Odeh');
  expect((await s.patch(user.token, '/me/mode', { mode: 'driver' })).body.error.code).toBe('DRIVER_NOT_APPROVED');
  expect((await s.post(user.token, '/rides', { start: { address: 'a', lng: 35.85, lat: 31.95 }, end: { address: 'b', lng: 35.95, lat: 31.95 }, departureAt: s.at(2 * HOUR).toISOString(), seats: 2 })).body.error.code).toBe('DRIVER_NOT_APPROVED');
  expect((await s.get(user.token, '/driver/profile')).body.error.code).toBe('NOT_A_DRIVER');
});

test('the application needs the terms and valid files; a complete one reaches Verification as a live alert and a queue item', async () => {
  verification = await adminLogin(s, 'verification');
  const alerts = (await s.socket(verification)).events('admin:verification_item');
  const files = { drivingLicence: PNG, vehicleLicence: PDF, insurance: JPEG };

  const noTerms = await s.upload('post', user.token, '/driver/application', { ...FIELDS, acceptTerms: 'false' }, files);
  expect([noTerms.status, noTerms.body.error.code]).toEqual([422, 'TERMS_NOT_ACCEPTED']);
  const badFile = await s.upload('post', user.token, '/driver/application', FIELDS, { ...files, insurance: Buffer.from('not an image') });
  expect([badFile.status, badFile.body.error.code]).toEqual([415, 'UNSUPPORTED_FILE_TYPE']);

  const applied = await s.upload('post', user.token, '/driver/application', FIELDS, files);
  expect(applied.status).toBe(201);
  expect(applied.body.data).toMatchObject({ status: 'pending', vehicle: { plateNumber: '55-98765', type: 'electric', seatCapacity: 4 } });
  expect(await waitFor(() => alerts.length === 1)).toBe(true);
  expect(alerts[0]).toEqual({ driverId: user.id, kind: 'application' });

  const queue = await s.get(verification, '/admin/verification/items');
  const item = queue.body.data.find(i => i.driverId === user.id);
  expect(item).toMatchObject({ kind: 'application', driver: { fullName: 'Rami Odeh' }, vehicle: { plateNumber: '55-98765' } });
  expect(item.documents.map(d => d.type).sort()).toEqual(['driving_licence', 'insurance', 'vehicle_licence']);
  expect((await s.link(verification, item.documents[0].fileUrl)).status).toBe(200); // the reviewer can open each file

  expect((await s.post(user.token, '/driver/application', {})).status).toBe(422); // a second application is not possible while this one waits
});

test('Verification approves: the driver is told, the role is approved, and driver mode works', async () => {
  expect((await s.put(user.token, '/me/device-token', { token: 'device-rami' })).status).toBe(204);
  const approved = await s.post(verification, `/admin/verification/items/${user.id}/approve`, {});
  expect(approved.status).toBe(200);
  expect(approved.body.data).toMatchObject({ driverId: user.id, kind: 'application', driverStatus: 'approved', reverificationDate: '2031-05-01' });
  expect(await waitFor(() => s.push.sent.some(m => m.token === 'device-rami' && m.data.type === 'DRIVER_APPROVED'))).toBe(true);
  expect((await s.get(verification, '/admin/verification/items')).body.data.some(i => i.driverId === user.id)).toBe(false);

  const profile = await s.get(user.token, '/driver/profile');
  expect(profile.body.data.status).toBe('approved');
  const mode = await s.patch(user.token, '/me/mode', { mode: 'driver' });
  expect([mode.status, mode.body.data.lastMode, mode.body.data.driver.status]).toEqual([200, 'driver', 'approved']);
});

test('with 4.00 JOD a ride is refused and the wallet says why; after one more JOD (5.00) the ride is created', async () => {
  await topUp(s, user, 4);
  expect(await wallet(s, user)).toMatchObject({ balance: '4.00', driverMinBalance: '5.00', isApprovedDriver: true, canOfferRides: false, withdrawable: '4.00' });
  const refused = await s.post(user.token, '/rides', { start: { address: 'Sweileh', lng: 35.85, lat: 31.95 }, end: { address: 'Downtown', lng: 35.95, lat: 31.95 }, departureAt: s.at(2 * HOUR).toISOString(), seats: 3 });
  expect([refused.status, refused.body.error.code]).toEqual([422, 'BALANCE_BELOW_DRIVER_MINIMUM']);
  expect(refused.body.error.details).toEqual({ required: '5.00', available: '4.00' });

  await topUp(s, user, 1);
  expect(await wallet(s, user)).toMatchObject({ balance: '5.00', canOfferRides: true });
  const ride = await createRide(s, user, { departIn: 3 * HOUR, seats: 3 });
  expect(ride).toMatchObject({ status: 'available', seatsTotal: 3, seatsAvailable: 3, vehicleType: 'electric', ratePerKm: '0.040' });
  expect(ride.route.length).toBeGreaterThanOrEqual(2);
  expect(ride.distanceKm).toBeGreaterThan(5);
  const mine = await s.get(user.token, '/rides/mine');
  expect(mine.body.data.map(r => r.id)).toEqual([ride.id]);
  await expectChecksClean(s);
});
