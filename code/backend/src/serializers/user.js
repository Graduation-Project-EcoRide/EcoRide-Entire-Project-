// The signed-in user as the apps see it (GET /me and the login answers). Never includes the password hash, token_version or other people's data.
const { iso, dateOnly, money } = require('../lib/serialize');
const { toCents, fromCents } = require('../db/money');

const photoUrl = row => (row.photo_path ? `/api/v1/users/${row.id}/photo` : null);

function toDriver(p) {
  if (!p) return null;
  return {
    status: p.driver_status,
    vehicle: { plateNumber: p.plate_number, model: p.vehicle_model, color: p.vehicle_color, type: p.vehicle_type, seatCapacity: p.seat_capacity },
    reverificationDate: dateOnly(p.reverification_date),
    pendingVehicleChange: p.pending_vehicle !== null && p.pending_vehicle !== undefined,
  };
}

// row: a `user` row. driverProfile: its driver_profile row or null. rating: ratingRepo.ratingSummary(userId).
function toMe(row, { driverProfile = null, rating }) {
  const balance = toCents(row.wallet_balance), held = toCents(row.held_balance);
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    photoUrl: photoUrl(row),
    status: row.status,
    lastMode: row.last_mode,
    driver: toDriver(driverProfile),
    wallet: { balance: money(row.wallet_balance), held: money(row.held_balance), available: fromCents(balance - held) },
    rating,
    createdAt: iso(row.created_at),
  };
}

module.exports = { toMe, toDriver, photoUrl };
