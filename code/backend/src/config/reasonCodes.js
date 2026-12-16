// Reason codes the API accepts (F14). X4 asks for reason codes but does not list them; these are the owner-approved lists.
// The stored text is "<CODE>: <note>" (or just the code), so Support and the apps can show it as written.
module.exports = Object.freeze({
  // The driver rejects a booking request (UC-14, F14).
  REQUEST_REJECT: Object.freeze(['PICKUP_TOO_FAR', 'ROUTE_MISMATCH', 'SCHEDULE_CHANGE', 'OTHER']),
  // The driver cancels a ride or removes a passenger (UC-24).
  DRIVER_CANCEL: Object.freeze(['VEHICLE_PROBLEM', 'EMERGENCY', 'SCHEDULE_CHANGE', 'OTHER']),
  DRIVER_REMOVE: Object.freeze(['VEHICLE_PROBLEM', 'EMERGENCY', 'SCHEDULE_CHANGE', 'PASSENGER_UNREACHABLE', 'OTHER']),
  // The Finance admin rejects a top-up (UC-17).
  TOPUP_REJECT: Object.freeze(['REFERENCE_NOT_FOUND', 'AMOUNT_MISMATCH', 'PROOF_UNCLEAR', 'OTHER']),
  // The Verification admin rejects a driver application, renewal or vehicle change (UC-18).
  VERIFICATION_REJECT: Object.freeze(['DOCUMENT_UNREADABLE', 'DOCUMENT_EXPIRED', 'DETAILS_MISMATCH', 'NOT_ELECTRIC_OR_HYBRID', 'INSURANCE_INVALID', 'OTHER']),
});
