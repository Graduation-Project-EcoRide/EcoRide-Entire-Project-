// The driver's own view of their application (GET /driver/profile and the answers of the onboarding endpoints).
// Never includes the stored file paths of the documents.
const { iso, dateOnly } = require('../lib/serialize');

const vehicleOf = p => ({ plateNumber: p.plate_number, model: p.vehicle_model, color: p.vehicle_color, type: p.vehicle_type, seatCapacity: p.seat_capacity });

// driver_profile.pending_vehicle holds the new vehicle as JSON (mysql2 already parses it; a string is handled too).
function pendingVehicleOf(p) {
  if (p.pending_vehicle === null || p.pending_vehicle === undefined) return null;
  const v = typeof p.pending_vehicle === 'string' ? JSON.parse(p.pending_vehicle) : p.pending_vehicle;
  return { plateNumber: v.plate_number, model: v.vehicle_model, color: v.vehicle_color, type: v.vehicle_type, seatCapacity: v.seat_capacity };
}

const toDocument = d => ({ id: d.id, type: d.type, status: d.status, expiryDate: d.expiry_date, rejectReason: d.reject_reason || null, submittedAt: iso(d.submitted_at) });

// profile: a driver_profile row. documents: documentRepo.historyForDriver rows. pendingItem: 'application' | 'renewal' | 'vehicle_change' | null.
function toDriverProfile(profile, documents, pendingItem) {
  return {
    status: profile.driver_status,
    vehicle: vehicleOf(profile),
    pendingVehicle: pendingVehicleOf(profile),
    reverificationDate: dateOnly(profile.reverification_date),
    pendingItem,
    documents: documents.map(toDocument),
  };
}

module.exports = { toDriverProfile, toDocument, vehicleOf, pendingVehicleOf };
