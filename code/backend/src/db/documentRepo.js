// Driver documents and their review queue (FR01, FR13, UC-18). Files are stored by path in private storage.
const { mapErrors } = require('./errors');

// Documents are reviewed once: approve and reject only act on a pending row.

// `expiryDate` is required for a driving or vehicle licence and must be omitted for insurance (the CHECK enforces it).
// `now` is optional (defaults to the column default, UTC). Returns the new id.
async function insert(conn, { driverId, type, filePath, expiryDate = null, now = null }) {
  const cols = ['driver_id', 'type', 'file_path', 'expiry_date'];
  const vals = [driverId, type, filePath, expiryDate];
  if (now) { cols.push('submitted_at'); vals.push(now); }
  const [r] = await mapErrors(() => conn.query(`INSERT INTO driver_document (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals));
  return r.insertId;
}

// The Verification admin's queue: pending documents, oldest first, with the driver and vehicle details.
async function queue(conn) {
  const [rows] = await conn.query(
    `SELECT d.id, d.driver_id, d.type, d.file_path, DATE_FORMAT(d.expiry_date, '%Y-%m-%d') AS expiry_date, d.submitted_at,
            u.full_name, u.phone, p.driver_status, p.plate_number, p.vehicle_model, p.vehicle_color, p.vehicle_type, p.seat_capacity, p.pending_vehicle
     FROM driver_document d
     JOIN driver_profile p ON p.user_id = d.driver_id
     JOIN \`user\` u ON u.id = d.driver_id
     WHERE d.status = 'pending'
     ORDER BY d.submitted_at, d.id`);
  return rows;
}

// Approves a pending document (affectedRows 0 = already reviewed or unknown). Approving a driving or vehicle licence also
// recalculates the driver's reverification_date in the same connection (FR01): the earlier of the two latest approved expiries.
// Insurance has no expiry and never changes it. The date is left alone until both licences have an approved document.
async function approve(conn, id, adminId) {
  const [r] = await conn.query("UPDATE driver_document SET status = 'approved', reviewed_by = ? WHERE id = ? AND status = 'pending'", [adminId, id]);
  if (r.affectedRows === 1) {
    const [[doc]] = await conn.query('SELECT driver_id, type FROM driver_document WHERE id = ?', [id]);
    if (doc.type !== 'insurance') await recalculateReverificationDate(conn, doc.driver_id);
  }
  return r.affectedRows;
}

// Sets driver_profile.reverification_date from the latest approved licences. Returns the date, or null when it cannot be computed yet.
async function recalculateReverificationDate(conn, driverId) {
  const { reverificationDate } = await latestApprovedExpiries(conn, driverId);
  if (reverificationDate) await conn.query('UPDATE driver_profile SET reverification_date = ? WHERE user_id = ?', [reverificationDate, driverId]);
  return reverificationDate;
}

// A reason is required, so the driver can see why (chk_doc_reject).
async function reject(conn, id, adminId, reason) {
  if (typeof reason !== 'string' || reason.trim() === '') throw new RangeError('A rejection needs a reason');
  const [r] = await conn.query("UPDATE driver_document SET status = 'rejected', reviewed_by = ?, reject_reason = ? WHERE id = ? AND status = 'pending'", [adminId, reason, id]);
  return r.affectedRows;
}

// Expiry dates of the most recently submitted approved driving licence and vehicle licence (by submitted_at, ties by id; never by expiry date),
// as 'YYYY-MM-DD' strings. The re-verification date is the earlier of the two (FR01); it is null unless both exist.
async function latestApprovedExpiries(conn, driverId) {
  const [rows] = await conn.query(
    `SELECT d.type, DATE_FORMAT(d.expiry_date, '%Y-%m-%d') AS expiry_date
     FROM driver_document d
     WHERE d.driver_id = ? AND d.status = 'approved' AND d.type IN ('driving_licence', 'vehicle_licence')
       AND d.id = (SELECT d2.id FROM driver_document d2
                   WHERE d2.driver_id = d.driver_id AND d2.type = d.type AND d2.status = 'approved'
                   ORDER BY d2.submitted_at DESC, d2.id DESC LIMIT 1)`, [driverId]);
  const byType = Object.fromEntries(rows.map(r => [r.type, r.expiry_date]));
  const drivingLicence = byType.driving_licence || null;
  const vehicleLicence = byType.vehicle_licence || null;
  const reverificationDate = drivingLicence && vehicleLicence ? (drivingLicence < vehicleLicence ? drivingLicence : vehicleLicence) : null;
  return { drivingLicence, vehicleLicence, reverificationDate };
}

// A driver's pending documents with their stored file paths, oldest first (what the Verification admin reviews for one driver).
async function pendingForDriver(conn, driverId) {
  const [rows] = await conn.query(
    `SELECT id, driver_id, type, file_path, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date, status, submitted_at
     FROM driver_document WHERE driver_id = ? AND status = 'pending' ORDER BY submitted_at, id`, [driverId]);
  return rows;
}

// All of a driver's documents with their review result, newest first. The stored file path is included: do not show it to the driver.
async function historyForDriver(conn, driverId, { limit = 20 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const [rows] = await conn.query(
    `SELECT id, driver_id, type, file_path, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date, status, reviewed_by, reject_reason, submitted_at
     FROM driver_document WHERE driver_id = ? ORDER BY submitted_at DESC, id DESC LIMIT ?`, [driverId, lim]);
  return rows;
}

// The Verification queue, one entry per driver: the drivers who have pending documents, the one waiting longest first.
async function pendingDriverIds(conn, { limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `SELECT driver_id, MIN(submitted_at) AS oldest FROM driver_document WHERE status = 'pending'
     GROUP BY driver_id ORDER BY oldest, driver_id LIMIT ? OFFSET ?`, [lim, off]);
  return rows.map(r => r.driver_id);
}

// Pending documents of several drivers at once, oldest first.
async function pendingForDrivers(conn, driverIds) {
  if (!driverIds.length) return [];
  const [rows] = await conn.query(
    `SELECT id, driver_id, type, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date, status, submitted_at
     FROM driver_document WHERE status = 'pending' AND driver_id IN (?) ORDER BY submitted_at, id`, [driverIds]);
  return rows;
}

async function findById(conn, id) {
  const [rows] = await conn.query('SELECT * FROM driver_document WHERE id = ?', [id]);
  return rows[0] || null;
}

module.exports = { pendingDriverIds, pendingForDrivers, findById, pendingForDriver, historyForDriver, insert, queue, approve, reject, latestApprovedExpiries, recalculateReverificationDate };
