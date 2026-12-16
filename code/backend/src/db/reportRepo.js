// Admin reports (FR05, UC-19): Revenue, Active Users, Completed Rides and the inputs of the Carbon Reduction report.
// Ranges are [from, to) in UTC (from included, to excluded). Everything comes straight from the ledger and the ride and booking rows.
const { toCents } = require('./money');

const VEHICLE_TYPES = ['electric', 'hybrid'];

// Revenue is the commission the drivers paid: the sum of -amount of completed `commission` rows created in the range, minus the completed
// `reversal` rows (created in the range) that reverse a commission. Corrections count in the range where they were made, never by
// rewriting an earlier period. Returns { revenueCents, grossCents, reversedCents, ridesCharged, reversals }.
//   ridesCharged = the number of rides that were charged a commission in the range.
async function revenue(conn, from, to) {
  const [[earned]] = await conn.query(
    `SELECT COALESCE(SUM(-amount), 0) AS gross, COUNT(DISTINCT ride_id) AS rides FROM wallet_transaction
     WHERE type = 'commission' AND status = 'completed' AND created_at >= ? AND created_at < ?`, [from, to]);
  const [[reversed]] = await conn.query(
    `SELECT COALESCE(SUM(r.amount), 0) AS total, COUNT(*) AS n FROM wallet_transaction r JOIN wallet_transaction o ON o.id = r.reverses_id
     WHERE r.type = 'reversal' AND r.status = 'completed' AND o.type = 'commission' AND r.created_at >= ? AND r.created_at < ?`, [from, to]);
  const grossCents = toCents(earned.gross), reversedCents = toCents(reversed.total);
  return { revenueCents: grossCents - reversedCents, grossCents, reversedCents, ridesCharged: Number(earned.rides), reversals: Number(reversed.n) };
}

// Active Users (O2, the document's FR05/UC-19 definition): the number of distinct users who completed at least one ride in the 12 months before
// `endDate` (the end of the selected range, exclusive), as a passenger (booking.completed_at) or as a driver (ride.ended_at).
async function activeUsers(conn, endDate) {
  const [[r]] = await conn.query(
    `SELECT COUNT(*) AS n FROM (
       SELECT passenger_id AS user_id FROM booking WHERE status = 'completed' AND completed_at >= DATE_SUB(?, INTERVAL 12 MONTH) AND completed_at < ?
       UNION
       SELECT driver_id FROM ride WHERE status = 'completed' AND ended_at >= DATE_SUB(?, INTERVAL 12 MONTH) AND ended_at < ?
     ) AS active`, [endDate, endDate, endDate, endDate]);
  return Number(r.n);
}

// Rides completed in the range (by ended_at): the total and the count for each vehicle type (both types are always present).
async function completedRides(conn, from, to) {
  const [rows] = await conn.query(
    "SELECT vehicle_type, COUNT(*) AS n FROM ride WHERE status = 'completed' AND ended_at >= ? AND ended_at < ? GROUP BY vehicle_type", [from, to]);
  const byVehicleType = Object.fromEntries(VEHICLE_TYPES.map(v => [v, 0]));
  for (const r of rows) byVehicleType[r.vehicle_type] = Number(r.n);
  return { total: Object.values(byVehicleType).reduce((a, b) => a + b, 0), byVehicleType };
}

// One row per ride completed in the range, for the carbon report: the vehicle type, the distance the car drove (actual_km) and the
// kilometres of its passengers: the sum over the ride's completed bookings of (km_at_dropoff - km_at_pickup), or planned_km when either
// reading is missing (the O5 fallback). Distances are returned as 2-decimal strings, exactly as stored.
async function carbonInputs(conn, from, to) {
  const [rows] = await conn.query(
    `SELECT r.id AS ride_id, r.vehicle_type, r.actual_km, COALESCE(SUM(COALESCE(b.km_at_dropoff - b.km_at_pickup, b.planned_km)), 0) AS passenger_km
     FROM ride r LEFT JOIN booking b ON b.ride_id = r.id AND b.status = 'completed'
     WHERE r.status = 'completed' AND r.ended_at >= ? AND r.ended_at < ?
     GROUP BY r.id, r.vehicle_type, r.actual_km, r.ended_at ORDER BY r.ended_at, r.id`, [from, to]);
  return rows.map(r => ({ rideId: r.ride_id, vehicleType: r.vehicle_type, actualKm: String(r.actual_km), passengerKm: Number(r.passenger_km).toFixed(2) }));
}

module.exports = { revenue, activeUsers, completedRides, carbonInputs, VEHICLE_TYPES };
