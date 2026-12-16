// Phase 7: driver onboarding, document review and the pending_vehicle change flow.
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const userRepo = require('../src/db/userRepo');
const driverRepo = require('../src/db/driverRepo');
const documentRepo = require('../src/db/documentRepo');

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); });

const H = 'x'.repeat(60);
const VERIFIER = 4; // seeded Verification admin
let n = 0;
const phone = () => '+96279' + String(7000000 + ++n).slice(-7);
const plate = () => `T${n}-${++n}${Date.now() % 1000}`.slice(0, 15);
const vehicle = (over = {}) => ({ plateNumber: plate(), vehicleModel: 'Nissan Leaf', vehicleColor: 'White', vehicleType: 'electric', seatCapacity: 4, ...over });

// Always rolled back, so the seed data is never changed.
async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); return await fn(c); } finally { await c.rollback(); c.release(); }
}
const newUser = async c => {
  const { id } = await userRepo.createInactive(c, { fullName: 'Driver Test', phone: phone(), passwordHash: H });
  await userRepo.activate(c, id);
  return id;
};
// Inserts the 3 documents of a first application and returns their ids.
async function submitDocs(c, driverId, { driving = '2029-03-01', vehicleLic = '2027-09-01', now } = {}) {
  return {
    driving: await documentRepo.insert(c, { driverId, type: 'driving_licence', filePath: `d/${driverId}/dl.jpg`, expiryDate: driving, now }),
    vehicle: await documentRepo.insert(c, { driverId, type: 'vehicle_licence', filePath: `d/${driverId}/vl.jpg`, expiryDate: vehicleLic, now }),
    insurance: await documentRepo.insert(c, { driverId, type: 'insurance', filePath: `d/${driverId}/ins.jpg`, now }),
  };
}
// A complete approved driver.
async function approvedDriver(c, over = {}) {
  const id = await newUser(c);
  await driverRepo.applyAsDriver(c, id, vehicle(over));
  const docs = await submitDocs(c, id);
  for (const d of Object.values(docs)) await documentRepo.approve(c, d, VERIFIER);
  const { reverificationDate } = await documentRepo.latestApprovedExpiries(c, id);
  await driverRepo.setReverificationDate(c, id, reverificationDate);
  await driverRepo.setDriverStatus(c, id, 'approved');
  return id;
}
const insertRide = async (c, driverId) => {
  const [r] = await c.query(
    `INSERT INTO ride (driver_id, start_address, start_point, end_address, end_point, route, departure_at, est_duration_min, rate_per_km, vehicle_type, seats_total, seats_available)
     SELECT user_id, 'a', ST_GeomFromText('POINT(35.9 31.9)', 4326, 'axis-order=long-lat'), 'b', ST_GeomFromText('POINT(35.95 31.95)', 4326, 'axis-order=long-lat'),
            ST_GeomFromText('LINESTRING(35.9 31.9, 35.95 31.95)', 4326, 'axis-order=long-lat'), '2030-01-01 08:00:00', 20, 0.040, vehicle_type, seat_capacity - 1, seat_capacity - 1
     FROM driver_profile WHERE user_id = ?`, [driverId]);
  return r.insertId;
};
const rideType = async (c, id) => (await c.query('SELECT vehicle_type FROM ride WHERE id = ?', [id]))[0][0].vehicle_type;

describe('apply as a driver', () => {
  test('creates a pending profile with the vehicle columns (O7), and the seeded drivers can be read', () => t(async c => {
    const id = await newUser(c);
    const v = vehicle({ vehicleType: 'hybrid', seatCapacity: 5 });
    expect(await driverRepo.applyAsDriver(c, id, v)).toBe(id);
    expect(await driverRepo.findByUserId(c, id)).toMatchObject({
      user_id: id, driver_status: 'pending', plate_number: v.plateNumber, vehicle_model: 'Nissan Leaf', vehicle_color: 'White',
      vehicle_type: 'hybrid', seat_capacity: 5, reverification_date: null, pending_vehicle: null });
    expect(await driverRepo.findByUserId(c, 2)).toMatchObject({ driver_status: 'approved', pending_vehicle: { plate_number: '34-56789' } });
    expect(await driverRepo.findByUserId(c, 3)).toBeNull();
  }));

  test('a duplicate plate gives CONFLICT (uq_driver_plate), and so does applying twice', () => t(async c => {
    const a = await newUser(c), b = await newUser(c);
    const v = vehicle();
    await driverRepo.applyAsDriver(c, a, v);
    await expect(driverRepo.applyAsDriver(c, b, vehicle({ plateNumber: v.plateNumber }))).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_driver_plate' });
    await expect(driverRepo.applyAsDriver(c, b, vehicle({ plateNumber: v.plateNumber.toLowerCase() }))).rejects.toMatchObject({ code: 'CONFLICT' }); // plates compare case-insensitively
    await expect(driverRepo.applyAsDriver(c, a, vehicle())).rejects.toMatchObject({ code: 'CONFLICT' }); // one vehicle per driver
  }));

  test('bad vehicle data and an unknown user are refused', () => t(async c => {
    const id = await newUser(c);
    await expect(driverRepo.applyAsDriver(c, id, vehicle({ seatCapacity: 1 }))).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_driver_seats' });
    await expect(driverRepo.applyAsDriver(c, 999999, vehicle())).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
  }));

  test('a duplicate plate rolls the whole transaction back and leaves no orphan documents', async () => {
    const userId = (await userRepo.createInactive(pool, { fullName: 'Rollback Test', phone: phone(), passwordHash: H })).id; // committed on purpose
    try {
      await expect(withTransaction(pool, async c => {
        await driverRepo.applyAsDriver(c, userId, vehicle({ plateNumber: '12-34567' })); // Layla's plate
        await submitDocs(c, userId); // never reached
      })).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(await driverRepo.findByUserId(pool, userId)).toBeNull();
      expect((await pool.query('SELECT COUNT(*) AS n FROM driver_document WHERE driver_id = ?', [userId]))[0][0].n).toBe(0);

      // and a failure after the profile and the documents were written undoes all of it
      await expect(withTransaction(pool, async c => {
        await driverRepo.applyAsDriver(c, userId, vehicle());
        await submitDocs(c, userId);
        throw new Error('later step failed');
      })).rejects.toThrow('later step failed');
      expect(await driverRepo.findByUserId(pool, userId)).toBeNull();
      expect((await pool.query('SELECT COUNT(*) AS n FROM driver_document WHERE driver_id = ?', [userId]))[0][0].n).toBe(0);
    } finally {
      await pool.query('DELETE FROM `user` WHERE id = ?', [userId]);
    }
  });

  test('a full application: 3 documents, review, then the re-verification date is the earlier licence expiry', () => t(async c => {
    const id = await newUser(c);
    await driverRepo.applyAsDriver(c, id, vehicle());
    const docs = await submitDocs(c, id, { driving: '2029-03-01', vehicleLic: '2027-09-01' });
    expect(await documentRepo.latestApprovedExpiries(c, id)).toEqual({ drivingLicence: null, vehicleLicence: null, reverificationDate: null });
    for (const d of Object.values(docs)) expect(await documentRepo.approve(c, d, VERIFIER)).toBe(1);
    expect(await documentRepo.latestApprovedExpiries(c, id)).toEqual({ drivingLicence: '2029-03-01', vehicleLicence: '2027-09-01', reverificationDate: '2027-09-01' });
    await driverRepo.setReverificationDate(c, id, '2027-09-01');
    expect(await driverRepo.setDriverStatus(c, id, 'approved')).toBe(1);
    expect(await driverRepo.findByUserId(c, id)).toMatchObject({ driver_status: 'approved' });
    expect((await c.query('SELECT DATE_FORMAT(reverification_date, "%Y-%m-%d") AS d FROM driver_profile WHERE user_id = ?', [id]))[0][0].d).toBe('2027-09-01');
  }));

  test('the earlier date wins in both directions', () => t(async c => {
    const a = await newUser(c), b = await newUser(c);
    for (const [id, driving, veh, expected] of [[a, '2026-12-31', '2028-01-01', '2026-12-31'], [b, '2029-01-01', '2027-02-02', '2027-02-02']]) {
      await driverRepo.applyAsDriver(c, id, vehicle());
      const docs = await submitDocs(c, id, { driving, vehicleLic: veh });
      for (const d of Object.values(docs)) await documentRepo.approve(c, d, VERIFIER);
      expect((await documentRepo.latestApprovedExpiries(c, id)).reverificationDate).toBe(expected);
    }
  }));

  test('a renewed licence replaces the old one (latest approved by submission), and rejected or pending ones are ignored', () => t(async c => {
    const id = await newUser(c);
    await driverRepo.applyAsDriver(c, id, vehicle());
    const old = await submitDocs(c, id, { driving: '2026-12-31', vehicleLic: '2027-06-30', now: new Date('2026-01-01T00:00:00Z') });
    for (const d of Object.values(old)) await documentRepo.approve(c, d, VERIFIER);
    const renewed = await documentRepo.insert(c, { driverId: id, type: 'driving_licence', filePath: 'd/new.jpg', expiryDate: '2031-12-31', now: new Date('2026-12-01T00:00:00Z') });
    expect((await documentRepo.latestApprovedExpiries(c, id)).drivingLicence).toBe('2026-12-31'); // the renewal is still pending
    await documentRepo.approve(c, renewed, VERIFIER);
    expect(await documentRepo.latestApprovedExpiries(c, id)).toEqual({ drivingLicence: '2031-12-31', vehicleLicence: '2027-06-30', reverificationDate: '2027-06-30' });
    const rejected = await documentRepo.insert(c, { driverId: id, type: 'vehicle_licence', filePath: 'd/bad.jpg', expiryDate: '2020-01-01', now: new Date('2026-12-05T00:00:00Z') });
    await documentRepo.reject(c, rejected, VERIFIER, 'expired');
    expect((await documentRepo.latestApprovedExpiries(c, id)).vehicleLicence).toBe('2027-06-30');
  }));

  test('the seeded approved drivers: 1 and 2 re-verify on 2033-12-31, the pending applicant has nothing approved', () => t(async c => {
    expect((await documentRepo.latestApprovedExpiries(c, 1)).reverificationDate).toBe('2033-12-31');
    expect(await documentRepo.latestApprovedExpiries(c, 5)).toEqual({ drivingLicence: null, vehicleLicence: null, reverificationDate: null });
  }));
});

describe('rejection and resubmission', () => {
  test('resubmit works only for a rejected driver, resets to pending and takes the new vehicle', () => t(async c => {
    const v = vehicle({ vehicleType: 'hybrid' });
    expect(await driverRepo.resubmit(c, 10, v)).toBe(1); // seeded rejected driver
    expect(await driverRepo.findByUserId(c, 10)).toMatchObject({ driver_status: 'pending', plate_number: v.plateNumber, vehicle_type: 'hybrid', pending_vehicle: null });
    expect(await driverRepo.resubmit(c, 10, vehicle())).toBe(0); // no longer rejected
    expect(await driverRepo.resubmit(c, 1, vehicle())).toBe(0); // approved drivers cannot use it
    expect((await driverRepo.findByUserId(c, 1)).plate_number).toBe('12-34567');
  }));

  test('resubmit with a plate owned by another driver gives CONFLICT and keeps the rejection', () => t(async c => {
    await expect(driverRepo.resubmit(c, 10, vehicle({ plateNumber: '12-34567' }))).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await driverRepo.findByUserId(c, 10)).driver_status).toBe('rejected');
  }));

  test('a document is reviewed once: approve or reject act only on pending rows', () => t(async c => {
    const id = await newUser(c);
    await driverRepo.applyAsDriver(c, id, vehicle());
    const docs = await submitDocs(c, id);
    expect(await documentRepo.approve(c, docs.driving, VERIFIER)).toBe(1);
    expect(await documentRepo.approve(c, docs.driving, VERIFIER)).toBe(0);
    expect(await documentRepo.reject(c, docs.driving, VERIFIER, 'too late')).toBe(0);
    expect(await documentRepo.reject(c, docs.vehicle, VERIFIER, 'Plate unreadable')).toBe(1);
    expect(await documentRepo.approve(c, docs.vehicle, VERIFIER)).toBe(0);
    const [rows] = await c.query('SELECT id, status, reviewed_by, reject_reason FROM driver_document WHERE driver_id = ? ORDER BY id', [id]);
    expect(rows).toEqual([
      { id: docs.driving, status: 'approved', reviewed_by: VERIFIER, reject_reason: null },
      { id: docs.vehicle, status: 'rejected', reviewed_by: VERIFIER, reject_reason: 'Plate unreadable' },
      { id: docs.insurance, status: 'pending', reviewed_by: null, reject_reason: null },
    ]);
  }));

  test('a rejection needs a reason, and an unknown document affects 0 rows', () => t(async c => {
    await expect(documentRepo.reject(c, 13, VERIFIER, '')).rejects.toThrow(RangeError);
    await expect(documentRepo.reject(c, 13, VERIFIER, undefined)).rejects.toThrow(RangeError);
    expect(await documentRepo.approve(c, 999999, VERIFIER)).toBe(0);
  }));

  test('insurance cannot have an expiry date, licences must have one (INVALID_STATE)', () => t(async c => {
    await expect(documentRepo.insert(c, { driverId: 1, type: 'insurance', filePath: 'x', expiryDate: '2030-01-01' })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_doc_expiry' });
    await expect(documentRepo.insert(c, { driverId: 1, type: 'driving_licence', filePath: 'x' })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_doc_expiry' });
    await expect(documentRepo.insert(c, { driverId: 999999, type: 'insurance', filePath: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
  }));
});

describe('reverification_date is recalculated every time a licence is approved', () => {
  const dateOf = async (c, id) => (await c.query('SELECT DATE_FORMAT(reverification_date, "%Y-%m-%d") AS d FROM driver_profile WHERE user_id = ?', [id]))[0][0].d;
  const apply = async c => { const id = await newUser(c); await driverRepo.applyAsDriver(c, id, vehicle()); return id; };
  const doc = (c, driverId, type, expiryDate, at) => documentRepo.insert(c, { driverId, type, filePath: `x/${type}.jpg`, expiryDate, now: new Date(at) });

  test('stays empty until both licences are approved, then is the earlier expiry; insurance changes nothing', () => t(async c => {
    const id = await apply(c);
    const dl = await doc(c, id, 'driving_licence', '2029-03-01', '2026-01-01T00:00:00Z');
    const vl = await doc(c, id, 'vehicle_licence', '2027-09-01', '2026-01-01T00:00:00Z');
    const ins = await doc(c, id, 'insurance', null, '2026-01-01T00:00:00Z');
    await documentRepo.approve(c, dl, VERIFIER);
    expect(await dateOf(c, id)).toBeNull(); // only one licence approved so far
    await documentRepo.approve(c, vl, VERIFIER);
    expect(await dateOf(c, id)).toBe('2027-09-01');
    await documentRepo.approve(c, ins, VERIFIER);
    expect(await dateOf(c, id)).toBe('2027-09-01');
  }));

  test('a renewal moves the date only once it is approved; pending and rejected renewals change nothing', () => t(async c => {
    const id = await apply(c);
    for (const d of [await doc(c, id, 'driving_licence', '2027-03-01', '2026-01-01T00:00:00Z'), await doc(c, id, 'vehicle_licence', '2028-09-01', '2026-01-01T00:00:00Z')]) await documentRepo.approve(c, d, VERIFIER);
    expect(await dateOf(c, id)).toBe('2027-03-01');
    const renewal = await doc(c, id, 'driving_licence', '2031-03-01', '2026-06-01T00:00:00Z');
    expect(await dateOf(c, id)).toBe('2027-03-01'); // pending: the old approved licence stays in effect
    const bad = await doc(c, id, 'driving_licence', '2020-01-01', '2026-06-02T00:00:00Z');
    await documentRepo.reject(c, bad, VERIFIER, 'expired');
    expect(await dateOf(c, id)).toBe('2027-03-01'); // rejected: ignored
    await documentRepo.approve(c, renewal, VERIFIER);
    expect(await dateOf(c, id)).toBe('2028-09-01'); // now the vehicle licence is the earlier one
  }));

  test('latest means latest submitted, not latest expiry: an older document with a later expiry does not win', () => t(async c => {
    const id = await apply(c);
    const oldDl = await doc(c, id, 'driving_licence', '2035-01-01', '2026-01-01T00:00:00Z');
    const oldVl = await doc(c, id, 'vehicle_licence', '2035-01-01', '2026-01-01T00:00:00Z');
    for (const d of [oldDl, oldVl]) await documentRepo.approve(c, d, VERIFIER);
    expect(await dateOf(c, id)).toBe('2035-01-01');
    const newVl = await doc(c, id, 'vehicle_licence', '2027-02-02', '2026-07-01T00:00:00Z'); // new car, earlier expiry
    await documentRepo.approve(c, newVl, VERIFIER);
    expect(await dateOf(c, id)).toBe('2027-02-02');
    expect(await documentRepo.latestApprovedExpiries(c, id)).toEqual({ drivingLicence: '2035-01-01', vehicleLicence: '2027-02-02', reverificationDate: '2027-02-02' });
  }));

  test('the same submitted_at is broken by id (the higher id is the later one)', () => t(async c => {
    const id = await apply(c);
    const at = '2026-03-03T00:00:00Z';
    const first = await doc(c, id, 'driving_licence', '2040-01-01', at);
    const second = await doc(c, id, 'driving_licence', '2028-01-01', at);
    const vl = await doc(c, id, 'vehicle_licence', '2030-01-01', at);
    await documentRepo.approve(c, second, VERIFIER);
    await documentRepo.approve(c, first, VERIFIER);
    await documentRepo.approve(c, vl, VERIFIER);
    expect((await documentRepo.latestApprovedExpiries(c, id)).drivingLicence).toBe('2028-01-01');
    expect(await dateOf(c, id)).toBe('2028-01-01');
  }));

  test('approving an already-reviewed document does nothing, and recalculate can be called directly', () => t(async c => {
    const id = await apply(c);
    const dl = await doc(c, id, 'driving_licence', '2029-01-01', '2026-01-01T00:00:00Z');
    const vl = await doc(c, id, 'vehicle_licence', '2028-01-01', '2026-01-01T00:00:00Z');
    await documentRepo.approve(c, dl, VERIFIER);
    await documentRepo.approve(c, vl, VERIFIER);
    await driverRepo.setReverificationDate(c, id, '2099-01-01'); // someone changed it by hand
    expect(await documentRepo.approve(c, vl, VERIFIER)).toBe(0);
    expect(await dateOf(c, id)).toBe('2099-01-01'); // a no-op approval does not recalculate
    expect(await documentRepo.recalculateReverificationDate(c, id)).toBe('2028-01-01');
    expect(await dateOf(c, id)).toBe('2028-01-01');
    expect(await documentRepo.recalculateReverificationDate(c, 3)).toBeNull(); // not a driver: nothing to compute, nothing changes
  }));

  test('a vehicle change approved with an earlier-expiring licence pulls the date earlier for an approved driver', () => t(async c => {
    const id = await approvedDriver(c);
    expect(await dateOf(c, id)).toBe('2027-09-01');
    await driverRepo.requestVehicleChange(c, id, vehicle());
    const newVl = await doc(c, id, 'vehicle_licence', '2027-01-15', '2030-01-01T00:00:00Z');
    await documentRepo.approve(c, newVl, VERIFIER);
    expect(await dateOf(c, id)).toBe('2027-01-15');
  }));
});

describe('document queue', () => {
  test('lists pending documents oldest first, with driver and vehicle details', () => t(async c => {
    const q = await documentRepo.queue(c);
    expect(q.map(d => d.id)).toEqual([13, 14, 15, 10, 11]); // driver 5's set (24 Nov), then driver 2's change (27 Nov)
    expect(q[0]).toMatchObject({ driver_id: 5, type: 'driving_licence', expiry_date: '2029-08-01', full_name: 'Nour Saleh', phone: '+962791000005', driver_status: 'pending', plate_number: '45-67890', vehicle_type: 'hybrid' });
    expect(q[2].expiry_date).toBeNull(); // insurance
    expect(q[3]).toMatchObject({ driver_id: 2, pending_vehicle: { plate_number: '34-56789', vehicle_type: 'electric' } });
    expect(q.every(d => d.id !== 12)).toBe(true); // the rejected one is not in the queue
  }));

  test('an approved document leaves the queue and a new one joins at its submission time', () => t(async c => {
    await documentRepo.approve(c, 13, VERIFIER);
    const id = await documentRepo.insert(c, { driverId: 1, type: 'insurance', filePath: 'ins.jpg', now: new Date('2026-12-15T10:00:00Z') });
    const q = await documentRepo.queue(c);
    expect(q.map(d => d.id)).toEqual([14, 15, 10, 11, id]);
  }));
});

describe('vehicle change', () => {
  test('stores pending_vehicle once; a second request while one is pending affects 0 rows', () => t(async c => {
    const id = await approvedDriver(c);
    const v = vehicle({ vehicleType: 'hybrid', seatCapacity: 5, vehicleModel: 'Prius' });
    expect(await driverRepo.requestVehicleChange(c, id, v)).toBe(1);
    expect((await driverRepo.findByUserId(c, id)).pending_vehicle).toEqual({
      plate_number: v.plateNumber, vehicle_model: 'Prius', vehicle_color: 'White', vehicle_type: 'hybrid', seat_capacity: 5 });
    expect(await driverRepo.requestVehicleChange(c, id, vehicle())).toBe(0);
    expect((await driverRepo.findByUserId(c, id)).pending_vehicle.plate_number).toBe(v.plateNumber);
  }));

  test('only an approved driver can request a change', () => t(async c => {
    const pendingDriver = await newUser(c);
    await driverRepo.applyAsDriver(c, pendingDriver, vehicle());
    expect(await driverRepo.requestVehicleChange(c, pendingDriver, vehicle())).toBe(0);
    expect(await driverRepo.requestVehicleChange(c, 6, vehicle())).toBe(0); // suspended
    expect(await driverRepo.requestVehicleChange(c, 10, vehicle())).toBe(0); // rejected
    expect(await driverRepo.requestVehicleChange(c, 3, vehicle())).toBe(0); // not a driver at all
  }));

  test('approval copies all 5 fields and clears the JSON; approving again affects 0 rows', () => t(async c => {
    const id = await approvedDriver(c);
    const v = vehicle({ plateNumber: 'NEW-4455', vehicleModel: 'Hyundai Ioniq 5', vehicleColor: 'Blue', vehicleType: 'hybrid', seatCapacity: 5 });
    await driverRepo.requestVehicleChange(c, id, v);
    expect(await driverRepo.approveVehicleChange(c, id)).toBe(1);
    expect(await driverRepo.findByUserId(c, id)).toMatchObject({
      plate_number: 'NEW-4455', vehicle_model: 'Hyundai Ioniq 5', vehicle_color: 'Blue', vehicle_type: 'hybrid', seat_capacity: 5, pending_vehicle: null, driver_status: 'approved' });
    expect(await driverRepo.approveVehicleChange(c, id)).toBe(0);
    expect(await driverRepo.requestVehicleChange(c, id, vehicle())).toBe(1); // a new change can follow
  }));

  test('a ride created after approval copies the new vehicle_type; older rides keep theirs', () => t(async c => {
    const id = await approvedDriver(c, { vehicleType: 'electric' });
    const before = await insertRide(c, id);
    await driverRepo.requestVehicleChange(c, id, vehicle({ vehicleType: 'hybrid' }));
    const during = await insertRide(c, id); // still the old vehicle until approval
    await driverRepo.approveVehicleChange(c, id);
    const after = await insertRide(c, id);
    expect(await rideType(c, before)).toBe('electric');
    expect(await rideType(c, during)).toBe('electric');
    expect(await rideType(c, after)).toBe('hybrid');
  }));

  test('approving a change whose plate became taken gives CONFLICT and leaves everything unchanged', () => t(async c => {
    const id = await approvedDriver(c);
    const original = await driverRepo.findByUserId(c, id);
    await driverRepo.requestVehicleChange(c, id, vehicle({ plateNumber: 'RACE-001' }));
    const other = await newUser(c);
    await driverRepo.applyAsDriver(c, other, vehicle({ plateNumber: 'RACE-001' })); // someone registered it in the meantime
    await expect(driverRepo.approveVehicleChange(c, id)).rejects.toMatchObject({ code: 'CONFLICT', constraint: 'uq_driver_plate' });
    const after = await driverRepo.findByUserId(c, id);
    expect(after.pending_vehicle.plate_number).toBe('RACE-001');
    expect({ ...after, pending_vehicle: null }).toEqual({ ...original, pending_vehicle: null });
  }));

  test('rejecting a change clears the JSON and keeps the old vehicle', () => t(async c => {
    const id = await approvedDriver(c);
    const original = await driverRepo.findByUserId(c, id);
    await driverRepo.requestVehicleChange(c, id, vehicle());
    expect(await driverRepo.rejectVehicleChange(c, id)).toBe(1);
    expect(await driverRepo.findByUserId(c, id)).toEqual(original);
    expect(await driverRepo.rejectVehicleChange(c, id)).toBe(0);
  }));

  test('invalid pending_vehicle JSON gives INVALID_STATE (missing seat_capacity, bad type, too-long plate, too few seats)', () => t(async c => {
    const id = await approvedDriver(c);
    const { seatCapacity, ...missing } = vehicle();
    for (const bad of [missing, vehicle({ vehicleType: 'petrol' }), vehicle({ plateNumber: 'P'.repeat(16) }), vehicle({ seatCapacity: 1 }), vehicle({ seatCapacity: '4' })]) {
      await expect(driverRepo.requestVehicleChange(c, id, bad)).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_driver_pending_vehicle' });
    }
    expect((await driverRepo.findByUserId(c, id)).pending_vehicle).toBeNull();
  }));

  test('plateInUse sees registered plates and plates inside another driver pending_vehicle', () => t(async c => {
    expect(await driverRepo.plateInUse(c, '12-34567')).toBe(true); // Layla's plate
    expect(await driverRepo.plateInUse(c, '12-34567', 1)).toBe(false); // her own plate does not count against her
    expect(await driverRepo.plateInUse(c, '12-34567', 2)).toBe(true);
    expect(await driverRepo.plateInUse(c, '34-56789')).toBe(true); // inside Omar's pending_vehicle
    expect(await driverRepo.plateInUse(c, '34-56789', 2)).toBe(false);
    expect(await driverRepo.plateInUse(c, '34-56789', 1)).toBe(true);
    expect(await driverRepo.plateInUse(c, 'NOT-USED-1')).toBe(false);
    expect(await driverRepo.plateInUse(c, '99-99999', 1)).toBe(false);
  }));

  test('plateInUse sees a plate the moment another driver requests it', () => t(async c => {
    const id = await approvedDriver(c);
    expect(await driverRepo.plateInUse(c, 'FUTURE-77')).toBe(false);
    await driverRepo.requestVehicleChange(c, id, vehicle({ plateNumber: 'FUTURE-77' }));
    expect(await driverRepo.plateInUse(c, 'FUTURE-77')).toBe(true);
    expect(await driverRepo.plateInUse(c, 'future-77')).toBe(true); // case-insensitive, like the unique key
    await driverRepo.rejectVehicleChange(c, id);
    expect(await driverRepo.plateInUse(c, 'FUTURE-77')).toBe(false);
  }));
});

describe('driver status and re-verification', () => {
  test('approving needs a re-verification date first (INVALID_STATE otherwise)', () => t(async c => {
    const id = await newUser(c);
    await driverRepo.applyAsDriver(c, id, vehicle());
    await expect(driverRepo.setDriverStatus(c, id, 'approved')).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_driver_reverification' });
    await driverRepo.setReverificationDate(c, id, new Date('2027-05-05T00:00:00Z'));
    expect(await driverRepo.setDriverStatus(c, id, 'approved')).toBe(1);
    expect(await driverRepo.setDriverStatus(c, id, 'suspended')).toBe(1);
    expect(await driverRepo.setDriverStatus(c, id, 'rejected')).toBe(1);
    await expect(driverRepo.setDriverStatus(c, id, 'banned')).rejects.toThrow(RangeError);
    expect(await driverRepo.setDriverStatus(c, 999999, 'pending')).toBe(0);
  }));

  test('listDueForReverification returns approved drivers on or before today (+ withinDays), earliest first', () => t(async c => {
    expect((await driverRepo.listDueForReverification(c, '2033-12-30')).map(d => d.user_id)).toEqual([]);
    const due = await driverRepo.listDueForReverification(c, '2033-12-31');
    expect(due.map(d => d.user_id)).toEqual([1, 2]);
    expect(due[0]).toMatchObject({ reverification_date: '2033-12-31', full_name: 'Layla Haddad', phone: '+962791000001' });
    expect((await driverRepo.listDueForReverification(c, new Date('2033-12-01T00:00:00Z'), 30)).map(d => d.user_id)).toEqual([1, 2]);
    expect((await driverRepo.listDueForReverification(c, new Date('2033-11-30T00:00:00Z'), 30)).map(d => d.user_id)).toEqual([]);
    expect((await driverRepo.listDueForReverification(c, '2099-01-01')).map(d => d.user_id)).not.toContain(6); // suspended: not listed
    const earlier = await newUser(c);
    await driverRepo.applyAsDriver(c, earlier, vehicle());
    await driverRepo.setReverificationDate(c, earlier, '2027-01-15');
    await driverRepo.setDriverStatus(c, earlier, 'approved');
    expect((await driverRepo.listDueForReverification(c, '2033-12-31')).map(d => d.user_id)).toEqual([earlier, 1, 2]);
  }));

  test('setReverificationDate can clear the date', () => t(async c => {
    const id = await newUser(c);
    await driverRepo.applyAsDriver(c, id, vehicle());
    await driverRepo.setReverificationDate(c, id, '2027-01-01');
    await driverRepo.setReverificationDate(c, id, null);
    expect((await driverRepo.findByUserId(c, id)).reverification_date).toBeNull();
  }));
});

test('the whole cycle: apply, review, approve, change vehicle, approve change, ride copies, checks stay clean', () => t(async c => {
  const id = await approvedDriver(c, { vehicleType: 'electric' });
  expect(await driverRepo.requestVehicleChange(c, id, vehicle({ vehicleType: 'hybrid' }))).toBe(1);
  const docs = [
    await documentRepo.insert(c, { driverId: id, type: 'vehicle_licence', filePath: 'n/vl.jpg', expiryDate: '2026-12-31', now: new Date('2030-01-01T00:00:00Z') }),
    await documentRepo.insert(c, { driverId: id, type: 'insurance', filePath: 'n/ins.jpg', now: new Date('2030-01-01T00:00:00Z') }),
  ];
  for (const d of docs) await documentRepo.approve(c, d, VERIFIER);
  await driverRepo.approveVehicleChange(c, id);
  // the new car's licence expires earlier, so it now sets the re-verification date
  const { reverificationDate } = await documentRepo.latestApprovedExpiries(c, id);
  expect(reverificationDate).toBe('2026-12-31');
  await driverRepo.setReverificationDate(c, id, reverificationDate);
  expect(await rideType(c, await insertRide(c, id))).toBe('hybrid');
  const [[clean]] = await c.query(`SELECT COUNT(*) AS n FROM driver_profile d JOIN driver_profile o ON o.user_id <> d.user_id AND o.plate_number = CONVERT(JSON_UNQUOTE(JSON_EXTRACT(d.pending_vehicle, '$.plate_number')) USING utf8mb4) COLLATE utf8mb4_0900_ai_ci WHERE d.pending_vehicle IS NOT NULL`);
  expect(clean.n).toBe(0);
}));

test('the seeded database is unchanged after all rollbacks', async () => {
  const [[r]] = await pool.query(`SELECT (SELECT COUNT(*) FROM driver_profile) AS profiles, (SELECT COUNT(*) FROM driver_document) AS docs,
    (SELECT COUNT(*) FROM \`user\`) AS users, (SELECT driver_status FROM driver_profile WHERE user_id = 10) AS d10`);
  expect(r).toEqual({ profiles: 5, docs: 16, users: 10, d10: 'rejected' });
});
