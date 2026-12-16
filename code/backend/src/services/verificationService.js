// The Verification admin's work (FR01, FR04, UC-18, F24, F45): one queue of applications, renewals and vehicle changes, decided as
// whole items. Every decision runs in one transaction with its audit row and is announced only after it commits.
const { AppError } = require('../lib/errors');
const { ammanToday } = require('../lib/time');
const { iso } = require('../lib/serialize');
const { withTransaction } = require('../db/tx');
const driverRepo = require('../db/driverRepo');
const documentRepo = require('../db/documentRepo');
const auditRepo = require('../db/auditRepo');
const { reasonText } = require('../lib/reasons');
const { itemKind } = require('./driverOnboardingService');
const { vehicleOf, pendingVehicleOf } = require('../serializers/driver');

const fileUrl = id => `/api/v1/admin/documents/${id}/file`;


const toItem = (profileWithUser, pending, kind) => ({
  driverId: profileWithUser.user_id,
  kind,
  submittedAt: iso(pending[0].submitted_at), // the oldest pending document
  driver: { fullName: profileWithUser.full_name, phone: profileWithUser.phone },
  driverStatus: profileWithUser.driver_status,
  vehicle: vehicleOf(profileWithUser),
  pendingVehicle: pendingVehicleOf(profileWithUser),
  documents: pending.map(d => ({ id: d.id, type: d.type, expiryDate: d.expiry_date, submittedAt: iso(d.submitted_at), fileUrl: fileUrl(d.id) })),
});

// The queue, oldest first. A driver with pending documents that belong to no item (it cannot happen through the API) is left out.
async function listItems(deps, { limit, offset }) {
  const ids = await documentRepo.pendingDriverIds(deps.pool, { limit, offset });
  const [profiles, docs] = await Promise.all([driverRepo.listWithUser(deps.pool, ids), documentRepo.pendingForDrivers(deps.pool, ids)]);
  const items = [];
  for (const id of ids) {
    const profile = profiles.get(id);
    const pending = docs.filter(d => d.driver_id === id);
    const kind = profile && itemKind(profile, pending);
    if (kind) items.push(toItem(profile, pending, kind));
  }
  return items;
}

// One driver's pending item plus the whole document history, or 404 when nothing is waiting.
async function getItem(deps, driverId) {
  const profiles = await driverRepo.listWithUser(deps.pool, [driverId]);
  const profile = profiles.get(driverId);
  const pending = profile ? await documentRepo.pendingForDriver(deps.pool, driverId) : [];
  const kind = profile && pending.length ? itemKind(profile, pending) : null;
  if (!kind) throw new AppError('NOT_FOUND', 'Nothing is waiting for review for this driver.');
  const history = await documentRepo.historyForDriver(deps.pool, driverId, { limit: 200 });
  return {
    ...toItem(profile, pending, kind),
    history: history.map(d => ({ id: d.id, type: d.type, status: d.status, expiryDate: d.expiry_date, rejectReason: d.reject_reason || null, submittedAt: iso(d.submitted_at) })),
  };
}

// Locks the driver's profile and reads what is waiting. 404 if there is no such driver; 409 ITEM_CHANGED if nothing is waiting any
// more (another admin decided first).
async function lockItem(conn, driverId) {
  const [rows] = await conn.query('SELECT * FROM driver_profile WHERE user_id = ? FOR UPDATE', [driverId]);
  if (!rows.length) throw new AppError('NOT_FOUND', 'Driver not found.');
  const profile = rows[0];
  const pending = await documentRepo.pendingForDriver(conn, driverId);
  const kind = pending.length ? itemKind(profile, pending) : null;
  if (!kind) throw new AppError('ITEM_CHANGED', 'This item was already decided.');
  return { profile, pending, kind };
}

const APPROVED = { application: ['approve_driver', 'DRIVER_APPROVED'], renewal: ['approve_renewal', 'RENEWAL_APPROVED'], vehicle_change: ['approve_vehicle_change', 'VEHICLE_CHANGE_APPROVED'] };
const REJECTED = { application: ['reject_driver', 'DRIVER_REJECTED'], renewal: ['reject_renewal', 'RENEWAL_REJECTED'], vehicle_change: ['reject_vehicle_change', 'VEHICLE_CHANGE_REJECTED'] };

// Approves every pending document of the item and applies its effect:
//   application     the driver role becomes approved (the re-verification date = the earlier licence expiry, set by the document approval)
//   renewal         the date is recalculated; a SUSPENDED driver becomes approved again if the new date is today or later (F24)
//   vehicle_change  the new vehicle replaces the old one; a plate that became taken in the meantime gives 409 PLATE_ALREADY_REGISTERED
async function approve(deps, adminId, driverId, { note }, now) {
  const today = ammanToday(now);
  const out = await withTransaction(deps.pool, async conn => {
    const { profile, pending, kind } = await lockItem(conn, driverId);
    for (const d of pending) await documentRepo.approve(conn, d.id, adminId); // a licence also recalculates the re-verification date

    let { driver_status: status } = profile;
    const { reverificationDate } = await documentRepo.latestApprovedExpiries(conn, driverId);
    if (kind === 'application') {
      if (!reverificationDate) throw new AppError('ITEM_CHANGED', 'A licence is missing from this application.');
      if (reverificationDate < today) throw new AppError('DOCUMENT_EXPIRED', 'A licence is already expired. Reject the application instead.', { reverificationDate });
      await driverRepo.setDriverStatus(conn, driverId, 'approved');
      status = 'approved';
    } else if (kind === 'renewal') {
      if (status === 'suspended' && reverificationDate && reverificationDate >= today) {
        await driverRepo.setDriverStatus(conn, driverId, 'approved');
        status = 'approved';
      }
    } else {
      try {
        await driverRepo.approveVehicleChange(conn, driverId);
      } catch (err) {
        if (err.code === 'CONFLICT') throw new AppError('PLATE_ALREADY_REGISTERED', 'The new plate number was registered by someone else in the meantime.');
        throw err;
      }
      await documentRepo.recalculateReverificationDate(conn, driverId);
    }
    const [action] = APPROVED[kind];
    await auditRepo.record(conn, { adminId, action, targetType: 'driver', targetId: driverId, reason: note || null, now });
    const [after] = await conn.query("SELECT DATE_FORMAT(reverification_date, '%Y-%m-%d') AS d FROM driver_profile WHERE user_id = ?", [driverId]);
    return { kind, driverStatus: status, reverificationDate: after[0].d };
  });
  const [, type] = APPROVED[out.kind];
  return { result: { driverId, ...out }, notifications: [{ to: 'user', userId: driverId, type, params: {} }] };
}

// Rejects every pending document of the item with the reason, and applies the effect:
//   application     the driver role becomes rejected (the driver may apply again)
//   vehicle_change  the waiting vehicle is dropped (the old one stays)
//   renewal         nothing else changes: the driver keeps the current status until the re-verification date passes
async function reject(deps, adminId, driverId, { reasonCode, note }, now) {
  const reason = reasonText(reasonCode, note);
  const out = await withTransaction(deps.pool, async conn => {
    const { profile, pending, kind } = await lockItem(conn, driverId);
    for (const d of pending) await documentRepo.reject(conn, d.id, adminId, reason);
    let status = profile.driver_status;
    if (kind === 'application') { await driverRepo.setDriverStatus(conn, driverId, 'rejected'); status = 'rejected'; }
    if (kind === 'vehicle_change') await driverRepo.rejectVehicleChange(conn, driverId);
    const [action] = REJECTED[kind];
    await auditRepo.record(conn, { adminId, action, targetType: 'driver', targetId: driverId, reason, now });
    return { kind, driverStatus: status };
  });
  const [, type] = REJECTED[out.kind];
  return { result: { driverId, ...out }, notifications: [{ to: 'user', userId: driverId, type, params: { reason } }] };
}

// The file of one document (any status), for the Verification admin.
async function openDocument(deps, documentId) {
  const doc = await documentRepo.findById(deps.pool, documentId);
  if (!doc) throw new AppError('NOT_FOUND', 'Document not found.');
  return deps.files.open(doc.file_path);
}

module.exports = { listItems, getItem, approve, reject, openDocument, reasonText };
