// Backend phase B8: applying as a driver, resubmitting after a rejection, licence renewal, vehicle change (UC-15, FR01, FR13).
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const password = require('../../src/lib/password');
const { ammanToday } = require('../../src/lib/time');
const EVENTS = require('../../src/sockets/events');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PDF = Buffer.from('%PDF-1.4\n%fake\n');
const FILES = { drivingLicence: PNG, vehicleLicence: PDF, insurance: JPEG };

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5, YOUSEF = 10;
const APPLY = { plateNumber: '77-12345', vehicleModel: 'Kia EV6', vehicleColor: 'Green', vehicleType: 'electric', seatCapacity: '4', drivingLicenceExpiry: '2031-05-01', vehicleLicenceExpiry: '2029-12-31', acceptTerms: 'true' };
const CHANGE = { plateNumber: 'T8-NEW1', vehicleModel: 'Ioniq 6', vehicleColor: 'Grey', vehicleType: 'hybrid', seatCapacity: '5', vehicleLicenceExpiry: '2029-06-01' };

let ctx, dispatch, n = 0;
const auth = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const dirOf = userId => path.join(ctx.deps.uploadDir, 'documents', String(userId));
const filesIn = userId => (fs.existsSync(dirOf(userId)) ? fs.readdirSync(dirOf(userId)) : []);
const yesterday = () => ammanToday(new Date(Date.now() - 24 * 3600 * 1000));
const today = () => ammanToday(new Date());

// POST a multipart form: text fields plus files ({ name: Buffer }).
async function send(userId, urlPath, fields, files) {
  let req = request(ctx.app).post(`/api/v1${urlPath}`).set(await auth(userId));
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  for (const [k, buf] of Object.entries(files)) req = req.attach(k, buf, `${k}.bin`);
  return req;
}
const apply = (id, fields = APPLY, files = FILES) => send(id, '/driver/application', fields, files);
const change = (id, fields = CHANGE, files = { vehicleLicence: PNG, insurance: PDF }) => send(id, '/driver/vehicle-change', fields, files);
const renew = (id, fields, files) => send(id, '/driver/renewal', fields, files);
const dbProfile = async id => (await ctx.pool.query('SELECT * FROM driver_profile WHERE user_id = ?', [id]))[0][0];
const dbDocs = async id => (await ctx.pool.query('SELECT * FROM driver_document WHERE driver_id = ? ORDER BY id', [id]))[0];
const alerted = kind => dispatch.mock.calls.some(([items]) => items.some(i => i.to === 'admins' && i.roles[0] === 'verification' && i.event === EVENTS.ADMIN_VERIFICATION_ITEM && i.payload.kind === kind));

async function makeDriver(status, plate) {
  const phone = '+96279000' + String(8000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: 'Test Driver', phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  await ctx.pool.query(
    "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, ?, ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')", [id, status, plate]);
  return id;
}

beforeAll(async () => {
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => dispatch.mockClear());

describe('applying (UC-15)', () => {
  test('a passenger applies: pending, three pending documents stored privately, the Verification admins are alerted', async () => {
    const before = await request(ctx.app).get('/api/v1/driver/profile').set(await auth(SARA));
    expect([before.status, before.body.error.code]).toEqual([404, 'NOT_A_DRIVER']);

    const res = await apply(SARA);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'pending', pendingItem: 'application', reverificationDate: null, pendingVehicle: null,
      vehicle: { plateNumber: '77-12345', model: 'Kia EV6', color: 'Green', type: 'electric', seatCapacity: 4 },
    });
    expect(res.body.data.documents.map(d => [d.type, d.status, d.expiryDate]).sort()).toEqual([
      ['driving_licence', 'pending', '2031-05-01'], ['insurance', 'pending', null], ['vehicle_licence', 'pending', '2029-12-31'],
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/documents\/3|file_path|\.pdf|\.png|\.jpg/); // stored paths stay private

    const docs = await dbDocs(SARA);
    expect(docs).toHaveLength(3);
    for (const d of docs) expect(fs.existsSync(path.join(ctx.deps.uploadDir, ...d.file_path.split('/')))).toBe(true);
    expect(filesIn(SARA)).toHaveLength(3);
    expect((await dbProfile(SARA)).driver_status).toBe('pending');
    expect(alerted('application')).toBe(true);

    const again = await request(ctx.app).get('/api/v1/driver/profile').set(await auth(SARA));
    expect(again.body.data.pendingItem).toBe('application');
  });

  test('applying again while pending -> 409 ALREADY_APPLIED and nothing new is stored', async () => {
    const res = await apply(SARA, { ...APPLY, plateNumber: '77-99999' });
    expect([res.status, res.body.error.code]).toEqual([409, 'ALREADY_APPLIED']);
    expect(await dbDocs(SARA)).toHaveLength(3);
    expect(filesIn(SARA)).toHaveLength(3);
    expect((await dbProfile(SARA)).plate_number).toBe('77-12345');
  });

  test('a plate that is registered, or waits in another driver\'s vehicle change, -> 409 and the whole request rolls back', async () => {
    for (const plate of ['12-34567', '34-56789']) {
      const res = await apply(KHALED, { ...APPLY, plateNumber: plate });
      expect([res.status, res.body.error.code]).toEqual([409, 'PLATE_ALREADY_REGISTERED']);
    }
    expect(await dbProfile(KHALED)).toBeUndefined();
    expect(await dbDocs(KHALED)).toHaveLength(0);
    expect(filesIn(KHALED)).toEqual([]); // the saved files were removed again
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('invalid input is refused before anything is stored', async () => {
    const check = async (res, status, code) => { expect([res.status, res.body.error.code]).toEqual([status, code]); return res; };
    const expired = await check(await apply(KHALED, { ...APPLY, drivingLicenceExpiry: yesterday() }), 422, 'DOCUMENT_EXPIRED');
    expect(expired.body.error.details.field).toBe('drivingLicenceExpiry');
    await check(await apply(KHALED, { ...APPLY, vehicleLicenceExpiry: today() }), 422, 'DOCUMENT_EXPIRED'); // must be AFTER today
    await check(await apply(KHALED, { ...APPLY, acceptTerms: 'false' }), 422, 'TERMS_NOT_ACCEPTED');
    const { acceptTerms, ...noTerms } = APPLY;
    await check(await apply(KHALED, noTerms), 422, 'TERMS_NOT_ACCEPTED');
    const noInsurance = await check(await apply(KHALED, APPLY, { drivingLicence: PNG, vehicleLicence: PDF }), 422, 'FILE_REQUIRED');
    expect(noInsurance.body.error.details.field).toBe('insurance');
    await check(await apply(KHALED, { ...APPLY, vehicleType: 'petrol' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, { ...APPLY, seatCapacity: '1' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, { ...APPLY, seatCapacity: '10' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, { ...APPLY, plateNumber: 'bad plate!' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, { ...APPLY, drivingLicenceExpiry: '01/05/2031' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, { ...APPLY, extra: 'x' }), 422, 'VALIDATION_FAILED');
    await check(await apply(KHALED, APPLY, { ...FILES, insurance: Buffer.from('not a document') }), 415, 'UNSUPPORTED_FILE_TYPE');
    expect(await dbProfile(KHALED)).toBeUndefined();
    expect(filesIn(KHALED)).toEqual([]);
  });

  test('a plate is upper-cased', async () => {
    const id = await makeDriver('rejected', 'OLD-PLATE');
    const res = await apply(id, { ...APPLY, plateNumber: 'ab-1234' });
    expect(res.status).toBe(201);
    expect(res.body.data.vehicle.plateNumber).toBe('AB-1234');
  });

  test('a rejected applicant applies again: back to pending with a new set of documents', async () => {
    expect((await dbProfile(YOUSEF)).driver_status).toBe('rejected');
    const res = await apply(YOUSEF, { ...APPLY, plateNumber: '88-11111' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.pendingItem).toBe('application');
    expect(res.body.data.vehicle.plateNumber).toBe('88-11111');
    expect(res.body.data.documents).toHaveLength(4); // 3 new + the rejected one from before
    expect(res.body.data.documents.filter(d => d.status === 'pending')).toHaveLength(3);
    expect(res.body.data.documents.find(d => d.status === 'rejected').rejectReason).toBe('The driving licence has expired');
    expect(alerted('application')).toBe(true);
  });
});

describe('vehicle change (UC-15 1b)', () => {
  let khaled;
  beforeAll(async () => {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', 'T8-0004', 'Leaf', 'Red', 'electric', 4, '2031-01-01')", [KHALED]);
    khaled = KHALED;
  });

  test('a plate that is taken -> 409; an expired licence -> 422; only approved drivers may change', async () => {
    const taken = await change(khaled, { ...CHANGE, plateNumber: '23-45678' });
    expect([taken.status, taken.body.error.code]).toEqual([409, 'PLATE_ALREADY_REGISTERED']);
    expect((await change(khaled, { ...CHANGE, vehicleLicenceExpiry: yesterday() })).body.error.code).toBe('DOCUMENT_EXPIRED');
    const nour = await change(NOUR);
    expect([nour.status, nour.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
    const none = await makeDriver('approved', 'T8-TMP');
    await ctx.pool.query('DELETE FROM driver_profile WHERE user_id = ?', [none]);
    expect((await change(none)).status).toBe(403); // no profile at all
    expect((await dbProfile(khaled)).pending_vehicle).toBeNull();
    expect(filesIn(khaled)).toEqual([]);
  });

  test('the new vehicle waits in pending_vehicle; the old one stays; two pending documents; the admins are alerted', async () => {
    const res = await change(khaled);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'approved', pendingItem: 'vehicle_change',
      vehicle: { plateNumber: 'T8-0004', model: 'Leaf', color: 'Red', type: 'electric', seatCapacity: 4 },
      pendingVehicle: { plateNumber: 'T8-NEW1', model: 'Ioniq 6', color: 'Grey', type: 'hybrid', seatCapacity: 5 },
    });
    expect(res.body.data.documents.map(d => [d.type, d.status]).sort()).toEqual([['insurance', 'pending'], ['vehicle_licence', 'pending']]);
    expect((await dbProfile(khaled)).pending_vehicle).toEqual({ plate_number: 'T8-NEW1', vehicle_model: 'Ioniq 6', vehicle_color: 'Grey', vehicle_type: 'hybrid', seat_capacity: 5 });
    expect(filesIn(khaled)).toHaveLength(2);
    expect(alerted('vehicle_change')).toBe(true);
  });

  test('while it waits: no second change, no renewal, and no rides can be created (UC-15 1b)', async () => {
    const second = await change(khaled, { ...CHANGE, plateNumber: 'T8-NEW2' });
    expect([second.status, second.body.error.code]).toEqual([409, 'VEHICLE_CHANGE_PENDING']);
    const renewal = await renew(khaled, { drivingLicenceExpiry: '2031-05-01' }, { drivingLicence: PNG });
    expect([renewal.status, renewal.body.error.code]).toEqual([409, 'VEHICLE_CHANGE_PENDING']);
    const ride = await rideRepo.create(ctx.pool, {
      driverId: khaled, start: { address: 'a', coord: [35.9, 31.95] }, end: { address: 'b', coord: [35.95, 31.97] },
      routeCoords: [[35.9, 31.95], [35.95, 31.97]], stops: [], departureAt: new Date(Date.now() + 3 * 3600 * 1000), estDurationMin: 20, seats: 2 });
    expect(ride).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('Omar already has a change waiting (seed): both a new change and a renewal are refused', async () => {
    expect((await change(OMAR)).body.error.code).toBe('VEHICLE_CHANGE_PENDING');
    expect((await renew(OMAR, { drivingLicenceExpiry: '2031-05-01' }, { drivingLicence: PNG })).body.error.code).toBe('VEHICLE_CHANGE_PENDING');
  });
});

describe('licence renewal (UC-15 1a)', () => {
  test('one licence, or both, with their expiry dates -> 201 and the admins are alerted', async () => {
    const res = await renew(LAYLA, { drivingLicenceExpiry: '2036-05-01' }, { drivingLicence: JPEG });
    expect(res.status).toBe(201);
    expect(res.body.data.pendingItem).toBe('renewal');
    expect(res.body.data.status).toBe('approved'); // nothing changes until the Verification admin decides
    expect(res.body.data.reverificationDate).toBe('2033-12-31');
    expect(res.body.data.documents[0]).toMatchObject({ type: 'driving_licence', status: 'pending', expiryDate: '2036-05-01' });
    expect(alerted('renewal')).toBe(true);

    const both = await renew(await makeDriver('approved', 'T8-BOTH'), { drivingLicenceExpiry: '2036-05-01', vehicleLicenceExpiry: '2030-01-01' }, { drivingLicence: PNG, vehicleLicence: PDF });
    expect(both.status).toBe(201);
    expect(both.body.data.documents.map(d => d.type).sort()).toEqual(['driving_licence', 'vehicle_licence']);
  });

  test('while a renewal waits: another renewal and a vehicle change are refused', async () => {
    const again = await renew(LAYLA, { vehicleLicenceExpiry: '2031-05-01' }, { vehicleLicence: PNG });
    expect([again.status, again.body.error.code]).toEqual([409, 'RENEWAL_ALREADY_PENDING']);
    const veh = await change(LAYLA);
    expect([veh.status, veh.body.error.code]).toEqual([409, 'RENEWAL_ALREADY_PENDING']);
  });

  test('a suspended driver may renew (the way back, F24); a pending applicant and a non-driver may not', async () => {
    const suspended = await makeDriver('suspended', 'T8-SUSP');
    const ok = await renew(suspended, { vehicleLicenceExpiry: '2031-05-01' }, { vehicleLicence: PNG });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ status: 'suspended', pendingItem: 'renewal' });

    const nour = await renew(NOUR, { vehicleLicenceExpiry: '2031-05-01' }, { vehicleLicence: PNG });
    expect([nour.status, nour.body.error.code]).toEqual([403, 'DRIVER_NOT_APPROVED']);
    const { id: plain } = await userRepo.createInactive(ctx.pool, { fullName: 'Plain', phone: '+962790009991', passwordHash: await password.hash('Test@1234') });
    await userRepo.activate(ctx.pool, plain);
    expect((await renew(plain, { vehicleLicenceExpiry: '2031-05-01' }, { vehicleLicence: PNG })).status).toBe(403);
  });

  test('every file needs its date and every date its file; at least one licence; no expired dates', async () => {
    const id = await makeDriver('approved', 'T8-VAL');
    const noDate = await renew(id, {}, { drivingLicence: PNG });
    expect([noDate.status, noDate.body.error.code]).toEqual([422, 'VALIDATION_FAILED']);
    expect(noDate.body.error.details[0].path).toBe('drivingLicenceExpiry');
    const noFile = await renew(id, { drivingLicenceExpiry: '2031-05-01', vehicleLicenceExpiry: '2031-05-01' }, { drivingLicence: PNG });
    expect([noFile.status, noFile.body.error.code, noFile.body.error.details[0].path]).toEqual([422, 'VALIDATION_FAILED', 'vehicleLicence']);
    const dateOnly = await renew(id, { vehicleLicenceExpiry: '2031-05-01' }, {});
    expect([dateOnly.status, dateOnly.body.error.code]).toEqual([422, 'FILE_REQUIRED']); // no licence at all
    const nothing = await renew(id, {}, {});
    expect([nothing.status, nothing.body.error.code]).toEqual([422, 'FILE_REQUIRED']);
    const expired = await renew(id, { drivingLicenceExpiry: yesterday() }, { drivingLicence: PNG });
    expect([expired.status, expired.body.error.code]).toEqual([422, 'DOCUMENT_EXPIRED']);
    const wrongType = await renew(id, { drivingLicenceExpiry: '2031-05-01' }, { drivingLicence: Buffer.from('plain text') });
    expect(wrongType.status).toBe(415);
    expect(await dbDocs(id)).toHaveLength(0);
    expect(filesIn(id)).toEqual([]);
  });
});

describe('GET /driver/profile', () => {
  test('shows what is waiting: Omar a vehicle change, Nour an application, Layla (approved, nothing waiting) nothing', async () => {
    const omar = (await request(ctx.app).get('/api/v1/driver/profile').set(await auth(OMAR))).body.data;
    expect(omar).toMatchObject({
      status: 'approved', pendingItem: 'vehicle_change', reverificationDate: '2033-12-31',
      pendingVehicle: { plateNumber: '34-56789', model: 'Hyundai Ioniq 5', color: 'Blue', type: 'electric', seatCapacity: 5 },
    });
    expect(omar.documents.filter(d => d.status === 'pending').map(d => d.id).sort()).toEqual([10, 11]);
    expect(omar.documents[0].id).toBeGreaterThan(omar.documents[omar.documents.length - 1].id); // newest first

    const nour = (await request(ctx.app).get('/api/v1/driver/profile').set(await auth(NOUR))).body.data;
    expect([nour.status, nour.pendingItem]).toEqual(['pending', 'application']);
    expect(nour.documents.find(d => d.rejectReason).rejectReason).toMatch(/blurry/);
    expect((await request(ctx.app).get('/api/v1/driver/profile')).status).toBe(401);
  });
});
