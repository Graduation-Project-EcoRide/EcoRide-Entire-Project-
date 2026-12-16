// Applying to become a driver, renewing licences and changing the vehicle (FR01, FR13, UC-15, F24, F30, F45).
// The Verification admin decides in phase B9. An "item" is one thing waiting for that admin:
//   application     the driver role is pending (a first application, or a new one after a rejection)
//   vehicle_change  a new vehicle waits in driver_profile.pending_vehicle
//   renewal         an approved or suspended driver sent new licences
// A renewal and a vehicle change can never wait at the same time, so every item is unambiguous (F45).
const { AppError } = require('../lib/errors');
const { ammanToday } = require('../lib/time');
const { withTransaction } = require('../db/tx');
const driverRepo = require('../db/driverRepo');
const documentRepo = require('../db/documentRepo');
const EVENTS = require('../sockets/events');
const { toDriverProfile } = require('../serializers/driver');

const LICENCE_TYPES = ['driving_licence', 'vehicle_licence'];

// 'application' | 'vehicle_change' | 'renewal' | null. pendingDocs: documentRepo.pendingForDriver rows.
function itemKind(profile, pendingDocs) {
  if (profile.driver_status === 'pending') return 'application';
  if (profile.pending_vehicle !== null && profile.pending_vehicle !== undefined) return 'vehicle_change';
  if (['approved', 'suspended'].includes(profile.driver_status) && pendingDocs.some(d => LICENCE_TYPES.includes(d.type))) return 'renewal';
  return null;
}

async function profileView(conn, userId) {
  const profile = await driverRepo.findByUserId(conn, userId);
  if (!profile) throw new AppError('NOT_A_DRIVER', 'You have not applied to become a driver.');
  const [pending, documents] = await Promise.all([documentRepo.pendingForDriver(conn, userId), documentRepo.historyForDriver(conn, userId, { limit: 20 })]);
  return toDriverProfile(profile, documents, itemKind(profile, pending));
}

// `acceptTerms` is required (UC-15 step 6) and is not stored. Multipart sends it as the text "true".
function assertTerms(value) {
  if (value !== true && value !== 'true') throw new AppError('TERMS_NOT_ACCEPTED', 'Accept the driver terms of service to continue.');
}

// A licence must expire after today's date in Jordan.
function assertNotExpired(expiryDate, field, now) {
  if (expiryDate <= ammanToday(now)) throw new AppError('DOCUMENT_EXPIRED', 'This document is already expired. Upload a valid one.', { field });
}

const vehicleOf = b => ({ plateNumber: b.plateNumber, vehicleModel: b.vehicleModel, vehicleColor: b.vehicleColor, vehicleType: b.vehicleType, seatCapacity: b.seatCapacity });
const plateTaken = () => new AppError('PLATE_ALREADY_REGISTERED', 'This plate number is already registered.');

// Saves the files, runs the transaction, and removes the files again if anything fails. Returns the new profile view and the admin alert.
// `work(conn, paths)` does the database part and returns the item kind.
async function withUploadedFiles(deps, userId, files, work) {
  const paths = {};
  try {
    for (const [name, spec] of Object.entries(files)) paths[name] = await deps.files.save({ kind: 'documents', userId, buffer: spec.buffer, ext: spec.ext });
    return await withTransaction(deps.pool, async conn => {
      const kind = await work(conn, paths);
      return { kind, profile: await profileView(conn, userId) };
    });
  } catch (err) {
    await Promise.all(Object.values(paths).map(p => deps.files.remove(p)));
    if (err && err.code === 'CONFLICT') throw plateTaken(); // uq_driver_plate: someone took the plate in the meantime
    throw err;
  }
}

const alert = (userId, kind) => [{ to: 'admins', roles: ['verification'], event: EVENTS.ADMIN_VERIFICATION_ITEM, payload: { driverId: userId, kind } }];

// ---------------------------------------------------------------------------------------------------------------------
// First application, or a new one after a rejection (UC-15)
// ---------------------------------------------------------------------------------------------------------------------
async function apply(deps, userId, body, uploads, now) {
  assertTerms(body.acceptTerms);
  assertNotExpired(body.drivingLicenceExpiry, 'drivingLicenceExpiry', now);
  assertNotExpired(body.vehicleLicenceExpiry, 'vehicleLicenceExpiry', now);
  const vehicle = vehicleOf(body);

  const result = await withUploadedFiles(deps, userId, uploads, async (conn, paths) => {
    const [rows] = await conn.query('SELECT driver_status FROM driver_profile WHERE user_id = ? FOR UPDATE', [userId]);
    const existing = rows[0];
    if (existing && existing.driver_status !== 'rejected') throw new AppError('ALREADY_APPLIED', 'You already applied to become a driver.');
    if (await driverRepo.plateInUse(conn, vehicle.plateNumber, userId)) throw plateTaken();
    if (existing) await driverRepo.resubmit(conn, userId, vehicle);
    else await driverRepo.applyAsDriver(conn, userId, vehicle);
    await documentRepo.insert(conn, { driverId: userId, type: 'driving_licence', filePath: paths.drivingLicence, expiryDate: body.drivingLicenceExpiry, now });
    await documentRepo.insert(conn, { driverId: userId, type: 'vehicle_licence', filePath: paths.vehicleLicence, expiryDate: body.vehicleLicenceExpiry, now });
    await documentRepo.insert(conn, { driverId: userId, type: 'insurance', filePath: paths.insurance, expiryDate: null, now });
    return 'application';
  });
  return { profile: result.profile, notifications: alert(userId, result.kind) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Licence renewal (UC-15 1a). `body` and `uploads` carry at least one (file + expiry) pair; the route checks that.
// ---------------------------------------------------------------------------------------------------------------------
async function renew(deps, userId, body, uploads, now) {
  const pairs = [['drivingLicence', 'driving_licence', 'drivingLicenceExpiry'], ['vehicleLicence', 'vehicle_licence', 'vehicleLicenceExpiry']].filter(([file]) => uploads[file]);
  for (const [, , expiry] of pairs) assertNotExpired(body[expiry], expiry, now);

  const result = await withUploadedFiles(deps, userId, uploads, async (conn, paths) => {
    const profile = await lockProfile(conn, userId);
    if (!['approved', 'suspended'].includes(profile.driver_status)) throw new AppError('DRIVER_NOT_APPROVED', 'You are not an approved driver.');
    if (profile.pending_vehicle !== null) throw new AppError('VEHICLE_CHANGE_PENDING', 'A vehicle change is waiting for review. Wait for the decision first.');
    const pending = await documentRepo.pendingForDriver(conn, userId);
    if (pending.some(d => LICENCE_TYPES.includes(d.type))) throw new AppError('RENEWAL_ALREADY_PENDING', 'A renewal is already waiting for review.');
    for (const [file, type, expiry] of pairs) {
      await documentRepo.insert(conn, { driverId: userId, type, filePath: paths[file], expiryDate: body[expiry], now });
    }
    return 'renewal';
  });
  return { profile: result.profile, notifications: alert(userId, result.kind) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Vehicle change (UC-15 1b): approved drivers only. The new vehicle waits in pending_vehicle until the Verification admin approves it;
// meanwhile no rides can be created.
// ---------------------------------------------------------------------------------------------------------------------
async function changeVehicle(deps, userId, body, uploads, now) {
  assertNotExpired(body.vehicleLicenceExpiry, 'vehicleLicenceExpiry', now);
  const vehicle = vehicleOf(body);

  const result = await withUploadedFiles(deps, userId, uploads, async (conn, paths) => {
    const profile = await lockProfile(conn, userId);
    if (profile.driver_status !== 'approved') throw new AppError('DRIVER_NOT_APPROVED', 'Only an approved driver can change the vehicle.');
    if (profile.pending_vehicle !== null) throw new AppError('VEHICLE_CHANGE_PENDING', 'A vehicle change is already waiting for review.');
    const pending = await documentRepo.pendingForDriver(conn, userId);
    if (pending.some(d => LICENCE_TYPES.includes(d.type))) throw new AppError('RENEWAL_ALREADY_PENDING', 'A renewal is waiting for review. Wait for the decision first.');
    if (await driverRepo.plateInUse(conn, vehicle.plateNumber, userId)) throw plateTaken();
    if ((await driverRepo.requestVehicleChange(conn, userId, vehicle)) !== 1) throw new AppError('VEHICLE_CHANGE_PENDING', 'A vehicle change is already waiting for review.');
    await documentRepo.insert(conn, { driverId: userId, type: 'vehicle_licence', filePath: paths.vehicleLicence, expiryDate: body.vehicleLicenceExpiry, now });
    await documentRepo.insert(conn, { driverId: userId, type: 'insurance', filePath: paths.insurance, expiryDate: null, now });
    return 'vehicle_change';
  });
  return { profile: result.profile, notifications: alert(userId, result.kind) };
}

// Locks the driver's profile row (so two requests of one driver run one after the other). A user without a profile is not a driver.
async function lockProfile(conn, userId) {
  const [rows] = await conn.query('SELECT * FROM driver_profile WHERE user_id = ? FOR UPDATE', [userId]);
  if (!rows.length) throw new AppError('DRIVER_NOT_APPROVED', 'You are not an approved driver.');
  return rows[0];
}

module.exports = { apply, renew, changeVehicle, profileView, itemKind, LICENCE_TYPES };
