// Backend phase B9: the Verification admin's queue and decisions (UC-18, FR01, F24, F45).
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const userRepo = require('../../src/db/userRepo');
const driverRepo = require('../../src/db/driverRepo');
const documentRepo = require('../../src/db/documentRepo');
const password = require('../../src/lib/password');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SUPER = 1, SUPPORT = 2, FINANCE = 3, VERIFICATION = 4;
const OMAR = 2, SARA = 3, NOUR = 5;

let ctx, n = 0;
const api = () => request(ctx.app);
const as = async adminId => ({ Authorization: `Bearer ${await ctx.adminToken(adminId)}` });
const ver = () => as(VERIFICATION);
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise(r => setTimeout(r, 10)); } return false; };
const dbProfile = async id => (await ctx.pool.query('SELECT * FROM driver_profile WHERE user_id = ?', [id]))[0][0];
const dbDocs = async id => (await ctx.pool.query('SELECT * FROM driver_document WHERE driver_id = ? ORDER BY id', [id]))[0];
const audit = async (action, targetId) => (await ctx.pool.query('SELECT * FROM audit_log WHERE action = ? AND target_id = ?', [action, targetId]))[0];
const approve = (id, body = {}, headers) => ver().then(h => api().post(`/api/v1/admin/verification/items/${id}/approve`).set(headers || h).send(body));
const reject = (id, body) => ver().then(h => api().post(`/api/v1/admin/verification/items/${id}/reject`).set(h).send(body));

// A user with a driver profile and pending documents ({ type: expiry } as given).
async function makeDriver({ status = 'pending', plate, date = '2031-01-01', docs = {}, deviceToken = null } = {}) {
  const phone = '+96279000' + String(9000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Driver ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (deviceToken) await userRepo.setDeviceToken(ctx.pool, id, deviceToken);
  await ctx.pool.query(
    "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, ?, ?, 'Leaf', 'Red', 'electric', 4, ?)",
    [id, status, plate || `V9-${n}`, status === 'pending' ? null : date]);
  for (const [type, expiry] of Object.entries(docs)) {
    await documentRepo.insert(ctx.pool, { driverId: id, type, filePath: `documents/${id}/${type}.png`, expiryDate: type === 'insurance' ? null : expiry });
  }
  return id;
}
const APPLICATION = { driving_licence: '2031-05-01', vehicle_licence: '2029-12-31', insurance: null };

beforeAll(async () => { ctx = await makeApp(); });
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => ctx.push.clear());

describe('the queue', () => {
  test('lists one entry per driver, the one waiting longest first, with a file URL for every document', async () => {
    const res = await api().get('/api/v1/admin/verification/items').set(await ver());
    expect(res.status).toBe(200);
    const [first, second] = res.body.data;
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, hasMore: false });
    expect(first).toMatchObject({ driverId: NOUR, kind: 'application', driverStatus: 'pending', submittedAt: '2026-11-24T10:00:00.000Z' }); // Nour's documents are older than Omar's
    expect(first.driver).toEqual({ fullName: 'Nour Saleh', phone: '+962791000005' });
    expect(first.documents.map(d => d.id)).toEqual([13, 14, 15]);
    expect(first.documents[0]).toEqual({ id: 13, type: 'driving_licence', expiryDate: '2029-08-01', submittedAt: '2026-11-24T10:00:00.000Z', fileUrl: '/api/v1/admin/documents/13/file' });
    expect(second).toMatchObject({ driverId: OMAR, kind: 'vehicle_change', driverStatus: 'approved' });
    expect(second.documents.map(d => d.id)).toEqual([10, 11]);
    expect(second.pendingVehicle).toEqual({ plateNumber: '34-56789', model: 'Hyundai Ioniq 5', color: 'Blue', type: 'electric', seatCapacity: 5 });
    expect(second.vehicle.plateNumber).toBe('23-45678');
    expect(JSON.stringify(res.body)).not.toMatch(/file_path|documents\/\d+\/\w+\.(jpg|png|pdf)/); // stored paths stay private
  });

  test('pagination: one per page, hasMore tells whether there is another', async () => {
    const p1 = await api().get('/api/v1/admin/verification/items?pageSize=1').set(await ver());
    expect([p1.body.data.length, p1.body.data[0].driverId, p1.body.meta.hasMore]).toEqual([1, NOUR, true]);
    const p2 = await api().get('/api/v1/admin/verification/items?pageSize=1&page=2').set(await ver());
    expect([p2.body.data.length, p2.body.data[0].driverId, p2.body.meta.hasMore]).toEqual([1, OMAR, false]);
    expect((await api().get('/api/v1/admin/verification/items?pageSize=0').set(await ver())).status).toBe(422);
  });

  test('one item with the whole document history; 404 when nothing is waiting', async () => {
    const res = await api().get(`/api/v1/admin/verification/items/${NOUR}`).set(await ver());
    expect(res.status).toBe(200);
    expect(res.body.data.documents.map(d => d.id)).toEqual([13, 14, 15]);
    expect(res.body.data.history.map(d => d.id)).toEqual([15, 14, 13, 12]); // newest first, includes the rejected one
    expect(res.body.data.history.find(d => d.id === 12)).toMatchObject({ status: 'rejected', rejectReason: 'Photo is blurry, the plate number cannot be read' });
    expect((await api().get('/api/v1/admin/verification/items/1').set(await ver())).status).toBe(404); // Layla: approved, nothing waiting
    expect((await api().get(`/api/v1/admin/verification/items/${SARA}`).set(await ver())).status).toBe(404); // no driver profile
    expect((await api().get('/api/v1/admin/verification/items/abc').set(await ver())).status).toBe(422);
  });

  test('only the Verification role: finance, support and even the super admin get 403 and an access_denied audit row', async () => {
    for (const admin of [FINANCE, SUPPORT, SUPER]) {
      for (const [method, url] of [['get', '/api/v1/admin/verification/items'], ['get', '/api/v1/admin/documents/1/file'], ['post', '/api/v1/admin/verification/items/5/approve']]) {
        const res = await api()[method](url).set(await as(admin));
        expect([res.status, res.body.error.code]).toEqual([403, 'FORBIDDEN']);
      }
    }
    const [rows] = await ctx.pool.query("SELECT admin_id FROM audit_log WHERE action = 'access_denied' AND reason LIKE '%verification%'");
    expect(rows).toHaveLength(6); // finance and support and super: the queue and the approve route (the file route has no "verification" in its path)
    expect((await api().get('/api/v1/admin/verification/items')).status).toBe(401);
    expect((await api().get('/api/v1/admin/verification/items').set({ Authorization: `Bearer ${await ctx.userToken(SARA)}` })).status).toBe(401);
    expect(await dbProfile(NOUR)).toMatchObject({ driver_status: 'pending' }); // nothing was decided
  });
});

describe('approving', () => {
  test('an application: the driver is approved, the date is the earlier licence expiry, it is audited, and the driver is told', async () => {
    await userRepo.setDeviceToken(ctx.pool, NOUR, 'nour-device');
    const res = await approve(NOUR, { note: 'Checked against the originals' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ driverId: NOUR, kind: 'application', driverStatus: 'approved', reverificationDate: '2027-12-01' }); // min(2029-08-01, 2027-12-01)

    const docs = await dbDocs(NOUR);
    expect(docs.filter(d => d.id >= 13).map(d => [d.status, d.reviewed_by])).toEqual([['approved', VERIFICATION], ['approved', VERIFICATION], ['approved', VERIFICATION]]);
    expect(docs.find(d => d.id === 12).status).toBe('rejected'); // the old rejected one is untouched
    expect(await dbProfile(NOUR)).toMatchObject({ driver_status: 'approved' });
    const [row] = await audit('approve_driver', NOUR);
    expect(row).toMatchObject({ admin_id: VERIFICATION, target_type: 'driver', reason: 'Checked against the originals' });

    expect(await waitFor(() => ctx.push.sent.length === 1)).toBe(true);
    expect(ctx.push.sent[0]).toMatchObject({ token: 'nour-device', data: { type: 'DRIVER_APPROVED' } });
    expect(ctx.push.sent[0].body).toBe('Your driver application was approved · تمت الموافقة على طلبك لتصبح سائقًا');

    const again = await approve(NOUR);
    expect([again.status, again.body.error.code]).toEqual([409, 'ITEM_CHANGED']); // already decided
    const queue = await api().get('/api/v1/admin/verification/items').set(await ver());
    expect(queue.body.data.map(i => i.driverId)).toEqual([OMAR]);
  });

  test('a vehicle change: the new vehicle replaces the old, the JSON is cleared, the date follows the new licence', async () => {
    const res = await approve(OMAR);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ driverId: OMAR, kind: 'vehicle_change', driverStatus: 'approved', reverificationDate: '2028-06-01' }); // min(2034-03-01, 2028-06-01)
    expect(await dbProfile(OMAR)).toMatchObject({
      plate_number: '34-56789', vehicle_model: 'Hyundai Ioniq 5', vehicle_color: 'Blue', vehicle_type: 'electric', seat_capacity: 5, pending_vehicle: null,
    });
    expect((await audit('approve_vehicle_change', OMAR))).toHaveLength(1);
    expect((await dbDocs(OMAR)).filter(d => [10, 11].includes(d.id)).every(d => d.status === 'approved')).toBe(true);
  });

  test('a vehicle change whose plate was taken meanwhile -> 409 and nothing changes', async () => {
    const id = await makeDriver({ status: 'approved', plate: 'OLD-0001', docs: { driving_licence: '2035-01-01', vehicle_licence: '2035-01-01' } });
    await ctx.pool.query("UPDATE driver_document SET status = 'approved', reviewed_by = 4 WHERE driver_id = ?", [id]); // the licences of the current vehicle were approved long ago
    await driverRepo.requestVehicleChange(ctx.pool, id, { plateNumber: 'PT-9999', vehicleModel: 'M', vehicleColor: 'C', vehicleType: 'hybrid', seatCapacity: 4 });
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'vehicle_licence', filePath: 'documents/x/v.png', expiryDate: '2030-01-01' });
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'insurance', filePath: 'documents/x/i.png' });
    await ctx.pool.query("UPDATE driver_profile SET plate_number = 'PT-9999' WHERE user_id = 6"); // someone else got the plate

    const res = await approve(id);
    expect([res.status, res.body.error.code]).toEqual([409, 'PLATE_ALREADY_REGISTERED']);
    expect((await dbProfile(id)).pending_vehicle).toMatchObject({ plate_number: 'PT-9999' });
    expect((await dbDocs(id)).filter(d => d.status === 'pending')).toHaveLength(2); // the document approvals were rolled back too
    expect(await audit('approve_vehicle_change', id)).toHaveLength(0);
    await ctx.pool.query("UPDATE driver_profile SET plate_number = '56-78901' WHERE user_id = 6");
  });

  test('a renewal of a SUSPENDED driver brings the role back when the new date is today or later (F24); the date is recalculated', async () => {
    const id = await makeDriver({ status: 'suspended', docs: { driving_licence: '2040-01-01', vehicle_licence: '2036-06-01' } });
    const res = await approve(id);
    expect(res.body.data).toEqual({ driverId: id, kind: 'renewal', driverStatus: 'approved', reverificationDate: '2036-06-01' });
    expect(await dbProfile(id)).toMatchObject({ driver_status: 'approved' });
    expect((await audit('approve_renewal', id))).toHaveLength(1);
  });

  test('a renewal whose new date is already past leaves a suspended driver suspended', async () => {
    const id = await makeDriver({ status: 'suspended', docs: { driving_licence: '2020-01-01', vehicle_licence: '2036-06-01' } });
    const res = await approve(id);
    expect(res.body.data).toEqual({ driverId: id, kind: 'renewal', driverStatus: 'suspended', reverificationDate: '2020-01-01' });
  });

  test('a renewal of an approved driver only moves the date', async () => {
    const id = await makeDriver({ status: 'approved', date: '2031-01-01', docs: { driving_licence: '2038-03-03' } });
    await ctx.pool.query("UPDATE driver_document SET status = 'approved', reviewed_by = 4 WHERE driver_id = ?", [id]); // pretend: now add the real renewal
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'vehicle_licence', filePath: 'documents/x/v0.png', expiryDate: '2032-02-02' });
    await ctx.pool.query("UPDATE driver_document SET status = 'approved', reviewed_by = 4 WHERE driver_id = ?", [id]);
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'vehicle_licence', filePath: 'documents/x/v1.png', expiryDate: '2034-04-04' });
    const res = await approve(id);
    expect(res.body.data).toEqual({ driverId: id, kind: 'renewal', driverStatus: 'approved', reverificationDate: '2034-04-04' }); // min(2038-03-03, 2034-04-04)
  });

  test('an application with an already expired licence -> 422 and everything stays pending; one without a licence -> 409', async () => {
    const expired = await makeDriver({ docs: { driving_licence: '2020-01-01', vehicle_licence: '2030-01-01', insurance: null } });
    const res = await approve(expired);
    expect([res.status, res.body.error.code]).toEqual([422, 'DOCUMENT_EXPIRED']);
    expect((await dbDocs(expired)).every(d => d.status === 'pending')).toBe(true);
    expect((await dbProfile(expired)).driver_status).toBe('pending');

    const noLicence = await makeDriver({ docs: { insurance: null, vehicle_licence: '2030-01-01' } });
    const res2 = await approve(noLicence);
    expect([res2.status, res2.body.error.code]).toEqual([409, 'ITEM_CHANGED']);
    expect((await dbProfile(noLicence)).driver_status).toBe('pending');
  });

  test('an unknown driver -> 404; a driver with nothing waiting -> 409 ITEM_CHANGED', async () => {
    expect((await approve(99999)).status).toBe(404);
    expect((await approve(1)).body.error.code).toBe('ITEM_CHANGED');
  });
});

describe('rejecting', () => {
  test('the reason must be a known code, and OTHER needs a note', async () => {
    const id = await makeDriver({ docs: APPLICATION });
    for (const body of [{}, { reasonCode: 'BECAUSE' }, { reasonCode: 'OTHER' }, { reasonCode: 'OTHER', note: '   ' }, { reasonCode: 'DOCUMENT_UNREADABLE', note: 'x'.repeat(201) }, { reasonCode: 'DOCUMENT_UNREADABLE', extra: 1 }]) {
      const res = await reject(id, body);
      expect([body, res.status, res.body.error.code]).toEqual([body, 422, 'VALIDATION_FAILED']);
    }
    expect((await reject(id, { reasonCode: 'OTHER' })).body.error.details[0].path).toBe('note');
    expect((await dbProfile(id)).driver_status).toBe('pending');
  });

  test('an application: documents rejected with "CODE: note", the role is rejected, audited, and the driver is told the reason', async () => {
    const id = await makeDriver({ docs: APPLICATION, deviceToken: 'rej-device' });
    const res = await reject(id, { reasonCode: 'DOCUMENT_UNREADABLE', note: 'blurry' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ driverId: id, kind: 'application', driverStatus: 'rejected' });
    const docs = await dbDocs(id);
    expect(docs.map(d => [d.status, d.reject_reason, d.reviewed_by])).toEqual(Array(3).fill(['rejected', 'DOCUMENT_UNREADABLE: blurry', VERIFICATION]));
    expect((await dbProfile(id)).driver_status).toBe('rejected');
    expect((await audit('reject_driver', id))[0]).toMatchObject({ reason: 'DOCUMENT_UNREADABLE: blurry', admin_id: VERIFICATION });
    expect(await waitFor(() => ctx.push.sent.length === 1)).toBe(true);
    expect(ctx.push.sent[0].data).toEqual({ type: 'DRIVER_REJECTED', reason: 'DOCUMENT_UNREADABLE: blurry' });
    expect(ctx.push.sent[0].body).toContain('rejected: DOCUMENT_UNREADABLE: blurry');
    expect((await reject(id, { reasonCode: 'OTHER', note: 'again' })).body.error.code).toBe('ITEM_CHANGED');
  });

  test('a code without a note is stored as just the code', async () => {
    const id = await makeDriver({ docs: APPLICATION });
    await reject(id, { reasonCode: 'INSURANCE_INVALID' });
    expect((await dbDocs(id))[0].reject_reason).toBe('INSURANCE_INVALID');
  });

  test('a vehicle change: the waiting vehicle is dropped and the old one stays', async () => {
    const id = await makeDriver({ status: 'approved', plate: 'KEEP-001', docs: { driving_licence: '2035-01-01' } });
    await ctx.pool.query("UPDATE driver_document SET status = 'approved', reviewed_by = 4 WHERE driver_id = ?", [id]);
    await driverRepo.requestVehicleChange(ctx.pool, id, { plateNumber: 'NEW-0001', vehicleModel: 'M', vehicleColor: 'C', vehicleType: 'hybrid', seatCapacity: 4 });
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'vehicle_licence', filePath: 'documents/x/v.png', expiryDate: '2030-01-01' });
    await documentRepo.insert(ctx.pool, { driverId: id, type: 'insurance', filePath: 'documents/x/i.png' });
    const res = await reject(id, { reasonCode: 'NOT_ELECTRIC_OR_HYBRID', note: 'It is a petrol car' });
    expect(res.body.data).toEqual({ driverId: id, kind: 'vehicle_change', driverStatus: 'approved' });
    expect(await dbProfile(id)).toMatchObject({ plate_number: 'KEEP-001', pending_vehicle: null, driver_status: 'approved' });
    expect((await audit('reject_vehicle_change', id))).toHaveLength(1);
  });

  test('a renewal: the driver keeps the current status and date', async () => {
    const id = await makeDriver({ status: 'approved', date: '2031-01-01', docs: { driving_licence: '2036-01-01' } });
    const res = await reject(id, { reasonCode: 'DOCUMENT_EXPIRED' });
    expect(res.body.data).toEqual({ driverId: id, kind: 'renewal', driverStatus: 'approved' });
    expect(await dbProfile(id)).toMatchObject({ driver_status: 'approved' });
    expect((await audit('reject_renewal', id))).toHaveLength(1);
  });
});

describe('document files', () => {
  test('an uploaded document can be opened by the Verification admin; a seeded row without a file gives 404 FILE_MISSING', async () => {
    const id = await makeDriver({ status: 'approved', docs: {} });
    const stored = await ctx.deps.files.save({ kind: 'documents', userId: id, buffer: PNG, ext: 'png' });
    const docId = await documentRepo.insert(ctx.pool, { driverId: id, type: 'driving_licence', filePath: stored, expiryDate: '2035-01-01' });
    const res = await api().get(`/api/v1/admin/documents/${docId}/file`).set(await ver());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/png/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(res.body).equals(PNG)).toBe(true);

    const seeded = await api().get('/api/v1/admin/documents/1/file').set(await ver());
    expect([seeded.status, seeded.body.error.code]).toEqual([404, 'FILE_MISSING']);
    const unknown = await api().get('/api/v1/admin/documents/99999/file').set(await ver());
    expect([unknown.status, unknown.body.error.code]).toEqual([404, 'NOT_FOUND']);
    expect((await api().get(`/api/v1/admin/documents/${docId}/file`)).status).toBe(401);
  });
});
