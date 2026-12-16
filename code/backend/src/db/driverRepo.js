// Driver profiles: onboarding, re-verification and the vehicle-change flow (FR01, FR13, UC-15, UC-18).
// A driver is a `user` row plus one `driver_profile` row (one registered vehicle).
// First application writes the vehicle columns directly (owner decision O7); later changes wait in
// `pending_vehicle` (JSON) until the Verification admin approves them. Every function takes the connection first.
const { mapErrors } = require('./errors');

const DRIVER_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];

// 'YYYY-MM-DD' for a Date, or the string as given.
function dateStr(d) {
  return d instanceof Date ? d.toISOString().slice(0, 10) : String(d);
}

function vehicleParams(v) {
  return [v.plateNumber, v.vehicleModel, v.vehicleColor, v.vehicleType, v.seatCapacity];
}

async function findByUserId(conn, userId) {
  const [rows] = await conn.query('SELECT * FROM driver_profile WHERE user_id = ?', [userId]);
  return rows[0] || null;
}

// First application (O7). A plate that is already registered gives CONFLICT. The service inserts the 3 documents in the same transaction.
async function applyAsDriver(conn, userId, vehicle) {
  await mapErrors(() => conn.query(
    "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity) VALUES (?, 'pending', ?, ?, ?, ?, ?)",
    [userId, ...vehicleParams(vehicle)]));
  return userId;
}

// Re-apply after a rejection: new vehicle details, back to pending. Returns affectedRows (0 = not rejected).
async function resubmit(conn, userId, vehicle) {
  const [r] = await mapErrors(() => conn.query(
    "UPDATE driver_profile SET plate_number = ?, vehicle_model = ?, vehicle_color = ?, vehicle_type = ?, seat_capacity = ?, driver_status = 'pending', pending_vehicle = NULL WHERE user_id = ? AND driver_status = 'rejected'",
    [...vehicleParams(vehicle), userId]));
  return r.affectedRows;
}

// True if the plate is another driver's registered plate or sits inside another driver's pending_vehicle (FR13 exception 2).
async function plateInUse(conn, plate, exceptUserId = null) {
  const [rows] = await conn.query(
    `SELECT 1 FROM driver_profile
     WHERE (? IS NULL OR user_id <> ?)
       AND (plate_number = ?
            OR CONVERT(JSON_UNQUOTE(JSON_EXTRACT(pending_vehicle, '$.plate_number')) USING utf8mb4) COLLATE utf8mb4_0900_ai_ci = ?)
     LIMIT 1`, [exceptUserId, exceptUserId, plate, plate]);
  return rows.length > 0;
}

// Stores the new vehicle for review. Only an approved driver with no change already waiting; returns affectedRows.
// The JSON must have all 5 fields (the CHECK refuses anything else with INVALID_STATE).
// The service inserts the new vehicle_licence and insurance documents as pending. While this is set, ride creation is blocked (UC-15 1b).
async function requestVehicleChange(conn, userId, vehicle) {
  const json = JSON.stringify({
    plate_number: vehicle.plateNumber, vehicle_model: vehicle.vehicleModel, vehicle_color: vehicle.vehicleColor,
    vehicle_type: vehicle.vehicleType, seat_capacity: vehicle.seatCapacity,
  });
  const [r] = await mapErrors(() => conn.query(
    "UPDATE driver_profile SET pending_vehicle = CAST(? AS JSON) WHERE user_id = ? AND driver_status = 'approved' AND pending_vehicle IS NULL",
    [json, userId]));
  return r.affectedRows;
}

// One statement: copy the 5 fields into the vehicle columns and clear the JSON. A plate that became taken gives
// CONFLICT and nothing changes. Returns affectedRows (0 = no change waiting).
async function approveVehicleChange(conn, userId) {
  const [r] = await mapErrors(() => conn.query(
    `UPDATE driver_profile SET
       plate_number  = JSON_UNQUOTE(JSON_EXTRACT(pending_vehicle, '$.plate_number')),
       vehicle_model = JSON_UNQUOTE(JSON_EXTRACT(pending_vehicle, '$.vehicle_model')),
       vehicle_color = JSON_UNQUOTE(JSON_EXTRACT(pending_vehicle, '$.vehicle_color')),
       vehicle_type  = JSON_UNQUOTE(JSON_EXTRACT(pending_vehicle, '$.vehicle_type')),
       seat_capacity = CAST(JSON_EXTRACT(pending_vehicle, '$.seat_capacity') AS UNSIGNED),
       pending_vehicle = NULL
     WHERE user_id = ? AND pending_vehicle IS NOT NULL`, [userId]));
  return r.affectedRows;
}

async function rejectVehicleChange(conn, userId) {
  const [r] = await conn.query('UPDATE driver_profile SET pending_vehicle = NULL WHERE user_id = ? AND pending_vehicle IS NOT NULL', [userId]);
  return r.affectedRows;
}

// 'approved' needs a reverification_date first (chk_driver_reverification, INVALID_STATE otherwise).
async function setDriverStatus(conn, userId, status) {
  if (!DRIVER_STATUSES.includes(status)) throw new RangeError(`status must be one of ${DRIVER_STATUSES.join(', ')}`);
  const [r] = await mapErrors(() => conn.query('UPDATE driver_profile SET driver_status = ? WHERE user_id = ?', [status, userId]));
  return r.affectedRows;
}

async function setReverificationDate(conn, userId, date) {
  const [r] = await conn.query('UPDATE driver_profile SET reverification_date = ? WHERE user_id = ?', [date === null ? null : dateStr(date), userId]);
  return r.affectedRows;
}

// Approved drivers whose reverification_date is on or before today + withinDays (default: today), earliest first.
async function listDueForReverification(conn, today, withinDays = 0) {
  const [rows] = await conn.query(
    `SELECT d.user_id, DATE_FORMAT(d.reverification_date, '%Y-%m-%d') AS reverification_date, u.full_name, u.phone, u.device_token
     FROM driver_profile d JOIN \`user\` u ON u.id = d.user_id
     WHERE d.driver_status = 'approved' AND d.reverification_date <= DATE_ADD(?, INTERVAL ? DAY)
     ORDER BY d.reverification_date, d.user_id`, [dateStr(today), withinDays]);
  return rows;
}

// Approved drivers whose reverification_date is exactly `date` ('YYYY-MM-DD'): the ones due a 30-day or 7-day reminder.
async function listReverifyingOn(conn, date) {
  const [rows] = await conn.query(
    `SELECT d.user_id, DATE_FORMAT(d.reverification_date, '%Y-%m-%d') AS reverification_date, u.full_name, u.phone, u.device_token
     FROM driver_profile d JOIN \`user\` u ON u.id = d.user_id WHERE d.driver_status = 'approved' AND d.reverification_date = ? ORDER BY d.user_id`, [dateStr(date)]);
  return rows;
}

// Account deletion (F12): the registered plate is released so the same car can be registered again, and a waiting vehicle change is
// dropped. The row, the documents and everything else stay (records are kept). Returns affectedRows.
async function releasePlate(conn, userId) {
  const [r] = await conn.query("UPDATE driver_profile SET plate_number = CONCAT('DEL-', user_id), pending_vehicle = NULL WHERE user_id = ?", [userId]);
  return r.affectedRows;
}

// Driver profiles with the user's name and phone, for the Verification admin. Returns a map by user id.
async function listWithUser(conn, userIds) {
  if (!userIds.length) return new Map();
  const [rows] = await conn.query(
    'SELECT d.*, u.full_name, u.phone FROM driver_profile d JOIN `user` u ON u.id = d.user_id WHERE d.user_id IN (?)', [userIds]);
  return new Map(rows.map(r => [r.user_id, r]));
}

module.exports = {
  listWithUser, releasePlate, findByUserId, applyAsDriver, resubmit, plateInUse, requestVehicleChange, approveVehicleChange, rejectVehicleChange,
  setDriverStatus, setReverificationDate, listDueForReverification, listReverifyingOn, DRIVER_STATUSES,
};
