// Fixed numbers from the requirements document that are NOT admin settings.
// (The 8 admin-editable values live in the `setting` table and are read at the moment they are used.)
// Durations are in minutes unless the name says otherwise.
module.exports = Object.freeze({
  // limits
  MAX_PENDING_PER_PASSENGER: 3,
  MAX_PENDING_PER_RIDE: 8,
  MAX_ACTIVE_RIDES: 4,
  MAX_STOPS: 5, // intermediate stops per ride (F31)

  // distances
  ARRIVED_RADIUS_M: 150,
  MAX_STOP_DETOUR_KM: 15,
  OSRM_FALLBACK_FACTOR: 1.3,

  // money (strings: DECIMAL values are handled as strings and integer cents)
  DEPOSIT_JOD: '1.00', // fixed, not a setting (owner decision O1)
  FARE_ROUNDING_CENTS: 5,
  // F56: a fare is never below 0.05 JOD (one rounding step), so a short trip is never free; the range shown at booking follows it
  MIN_FARE_CENTS: 5,
  // F56: the commission is the commission_per_ride setting, but never more than this share (percent) of the fares the ride earned
  RIDE_FEE_CAP_PERCENT: 20,
  LATE_COMPENSATION: '1.00',

  // departure and expiry
  SEARCH_MIN_LEAD_MIN: 60,
  DEPARTURE_MIN_LEAD_MIN: 90,
  DEPARTURE_MAX_LEAD_DAYS: 7,
  REQUEST_EXPIRY_HOURS: 12,
  REQUEST_EXPIRY_BEFORE_DEP_MIN: 30,
  BOOKING_WINDOW_EXTRA_MIN: 30,

  // trip lifecycle
  START_EARLY_MIN: 15,
  START_LATE_MIN: 30,
  NO_SHOW_WAIT_MIN: 10,
  END_PROMPT_EXTRA_MIN: 30,
  AUTO_END_EXTRA_MIN: 120,
  GPS_GAP_MIN: 5,
  GPS_MIN_INTERVAL_SEC: 4, // a fix sooner than this after the last one is ignored (F4)
  GPS_MAX_ACCURACY_M: 50, // a fix less accurate than this is ignored (F4)
  GPS_MAX_SPEED_KMH: 200, // a fix that would mean driving faster than this since the last counted point is a GPS glitch (review after B26)
  GPS_MIN_MOVE_KM: 0.01, // a move shorter than this is GPS noise (F44)

  RIDE_REMINDER_MIN: 15, // the reminder before departure (Phase 12)

  // passenger cancellation (FR10)
  FREE_CANCEL_AFTER_ACCEPT_MIN: 15,
  FREE_CANCEL_MIN_BEFORE_DEP_MIN: 60,
  FREE_CANCEL_EARLY_HOURS: 9,

  // driver cancellation (FR18)
  DRIVER_FREE_REMOVE_MIN: 10,
  DRIVER_FREE_CANCEL_HOURS: 12,
  LATE_CANCEL_FLAG_COUNT: 3,
  LATE_CANCEL_FLAG_DAYS: 30,

  // payment
  UNPAID_DEFAULT_HOURS: 24,
  CASH_AUTO_PAID_HOURS: 24,

  // retention and disputes
  CHAT_RETENTION_MONTHS: 1,
  CHAT_MAX_CHARS: 1000,
  NO_SHOW_DISPUTE_HOURS: 48,
  CASH_NOSHOW_DECISION_DAYS: 3,

  // re-verification
  REVERIFY_REMINDER_DAYS: Object.freeze([30, 7]),

  // OTP
  OTP_DIGITS: 5,
  OTP_TTL_MIN: 5,
  OTP_MAX_ATTEMPTS: 5,
  OTP_RESEND_SEC: 60,
  OTP_MAX_PER_15MIN: 3,
  OTP_MAX_PER_DAY: 5,

  // login
  LOGIN_MAX_FAILS: 5,

  // top-up review
  TOPUP_TARGET_HOURS: 4,
});
