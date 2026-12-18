/**
 * What an admin reads when the server refuses something (roadmap A-2.2). One text for every error code the backend defines
 * (`code/backend/src/lib/errorCodes.js`): `errors.test.ts` fails when the backend adds a code that has no text here, or when
 * this table names a code the backend does not have. The wording is for an admin, who acts for other people, so it speaks about
 * "the user", "the driver" and "the booking", not "you". Codes that only the mobile app can meet still have a text, so no refusal
 * ever shows a bare code.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Codes the website itself raises (the server never sends them). */
export const CLIENT_ERROR_TEXTS = {
  NETWORK_ERROR: 'The server cannot be reached. Check the connection and try again.',
  UNEXPECTED_RESPONSE: 'The server answered in a way the website does not understand. Try again, and report it if it keeps happening.',
} as const;

export const ADMIN_ERROR_TEXTS: Record<string, string> = {
  // the request itself and the session
  BAD_JSON: 'The request could not be read. Reload the page and try again.',
  VALIDATION_FAILED: 'Some fields are missing or invalid.',
  UNAUTHENTICATED: 'Your session ended. Sign in again.',
  INVALID_CREDENTIALS: 'The username or the password is wrong.',
  LOGIN_LOCKED: 'Too many failed attempts. Wait and try again.',
  RATE_LIMITED: 'Too many requests. Wait a few minutes and try again.',
  FORBIDDEN: 'Your role is not allowed to do this.',
  ROUTE_NOT_FOUND: 'The server does not have this page of its API. The website and the server are out of step: reload the page.',
  INTERNAL_ERROR: 'The server had an error. Try again, and report it if it keeps happening.',
  SERVICE_UNAVAILABLE: 'The server is not ready (its database is not reachable). Try again in a moment.',
  INVALID_PASSWORD: 'The password is wrong.',
  // accounts
  ACCOUNT_NOT_VERIFIED: 'This account has not verified its phone number yet.',
  ACCOUNT_SUSPENDED: 'This account is suspended.',
  ACCOUNT_BANNED: 'This account is banned.',
  ACCOUNT_DEACTIVATED: 'This admin account is deactivated. Ask a Super Admin.',
  INVALID_ACCOUNT_STATE: 'The account is not in a state that allows this (for example, only a suspended account can be reinstated).',
  BAN_IS_PERMANENT: 'A banned account cannot be reinstated.',
  USERNAME_TAKEN: 'This username is already taken.',
  CANNOT_DEACTIVATE_SELF: 'You cannot deactivate your own account.',
  ALREADY_INACTIVE: 'This admin is already deactivated.',
  PHONE_ALREADY_REGISTERED: 'This phone number is already registered.',
  SAME_PHONE: 'This is already the phone number of the account.',
  ACCOUNT_HAS_ACTIVE_ITEMS: 'The user still has active bookings or rides.',
  WALLET_NOT_EMPTY: 'The wallet still has money in it.',
  TERMS_NOT_ACCEPTED: 'The driver terms of service were not accepted.',
  // lookups and files
  NOT_FOUND: 'Not found. It may have been removed, or the link is wrong.',
  UNKNOWN_SETTING: 'There is no setting with that name.',
  NOT_A_DRIVER: 'This user has not applied to become a driver.',
  FILE_MISSING: 'The file is not available.',
  FILE_TOO_LARGE: 'The file is larger than 5 MB.',
  UNSUPPORTED_FILE_TYPE: 'This type of file is not accepted. Use a JPEG, a PNG or a PDF.',
  FILE_REQUIRED: 'A file is required.',
  // driver verification
  NOTHING_TO_VERIFY: 'There is nothing waiting for review.',
  ITEM_CHANGED: 'This item was already decided, or it changed. Reload the queue.',
  DOCUMENT_EXPIRED: 'A licence is already expired. Reject the application instead.',
  DRIVER_NOT_APPROVED: 'This user is not an approved driver.',
  ALREADY_APPLIED: 'This user already applied to become a driver.',
  PLATE_ALREADY_REGISTERED: 'This plate number is already registered to another driver.',
  RENEWAL_ALREADY_PENDING: 'A renewal is already waiting for review.',
  VEHICLE_CHANGE_PENDING: 'A vehicle change is already waiting for review.',
  // wallet and finance
  CLIQ_REFERENCE_USED: 'This CliQ reference number was already used.',
  TRANSFER_TIME_IN_FUTURE: 'The transfer time cannot be in the future.',
  INSUFFICIENT_BALANCE: 'The balance is too low.',
  NEGATIVE_BALANCE: 'The wallet has a negative balance that must be cleared first.',
  MIN_BALANCE_MUST_REMAIN: 'A minimum balance of 1 JOD must remain in the wallet.',
  AMOUNT_EXCEEDS_WITHDRAWABLE: 'The amount is more than can be withdrawn.',
  BALANCE_BELOW_DRIVER_MINIMUM: 'The balance is below the driver minimum, so no ride can be offered.',
  NOT_REVERSIBLE: 'Only a completed transaction can be reversed, and a reversal cannot be reversed.',
  ALREADY_REVERSED: 'This transaction was already reversed.',
  NOTHING_TO_REVERSE: 'There is nothing left to reverse here.',
  PAYOUT_NOT_ALLOWED: 'Only the balance of a banned user with nothing held can be paid out this way.',
  NOT_PAYABLE: 'There is nothing to pay for this booking.',
  PAYMENT_METHOD_LOCKED: 'The payment method can no longer be changed.',
  CASH_CONFIRM_NOT_ALLOWED: 'This cash payment cannot be confirmed: it is not an open cash payment, or it was already confirmed.',
  PASSENGER_NOT_CONFIRMED: 'The passenger has not confirmed the cash payment.',
  NOT_DISPUTED: 'This payment is not in dispute.',
  // support
  TICKET_CLOSED: 'This ticket is already resolved or merged.',
  MERGE_NOT_ALLOWED: 'The ticket to merge into does not exist, is already merged, or is this same ticket.',
  BOOKING_REQUIRED: 'The request needs the booking it is about.',
  NO_SHOW_TOO_EARLY: 'A no-show can be marked only after the waiting time has passed.',
  NO_SHOW_DISPUTE_WINDOW_CLOSED: 'A no-show can be disputed only within 48 hours of being marked.',
  RATING_NOT_ALLOWED: 'A rating is allowed once, after the trip is paid.',
  CHAT_CLOSED: 'The chat is closed.',
  MESSAGE_TOO_LONG: 'The message is too long.',
  // rides and bookings
  RIDE_NOT_EDITABLE: 'This ride can no longer be edited.',
  RIDE_NOT_AVAILABLE: 'This ride is no longer available.',
  RIDE_NOT_CANCELLABLE: 'This ride has already ended or was cancelled.',
  RIDE_LOCKED_AFTER_ACCEPTANCE: 'This ride cannot be changed after a passenger was accepted.',
  RIDE_FULL: 'The ride is full.',
  RIDE_ALREADY_STARTED: 'The ride has already started or ended.',
  RIDE_NOT_STARTABLE: 'This ride cannot be started.',
  RIDE_NOT_IN_PROGRESS: 'This ride is not in progress.',
  NOT_IN_PROGRESS: 'This ride is not in progress.',
  RIDE_PENDING_LIMIT: 'This ride has too many requests waiting.',
  RIDE_AFTER_REVERIFICATION: 'The ride departs after the driver’s re-verification date.',
  ACTIVE_RIDE_LIMIT: 'The driver has reached the limit of active rides.',
  DEPARTURE_OUT_OF_WINDOW: 'The departure must be between 90 minutes and 7 days from now.',
  DEPARTURE_TOO_SOON: 'This ride leaves in less than 60 minutes and can no longer be booked.',
  SEATS_OUT_OF_RANGE: 'The number of seats is not allowed for this vehicle.',
  SEATS_BELOW_ACCEPTED: 'There cannot be fewer seats than the passengers already accepted.',
  SEATS_CAN_ONLY_INCREASE: 'After a passenger is accepted, seats can only be added.',
  STOP_DETOUR_TOO_LONG: 'A stop adds too much to the route.',
  SCHEDULE_OVERLAP: 'This overlaps another ride or booking of the same person.',
  ALREADY_REQUESTED: 'This passenger already has a booking on the ride.',
  CANNOT_CANCEL: 'This booking can no longer be cancelled.',
  NOT_PENDING: 'This request was already answered.',
  NOT_ACCEPTED: 'This booking is not accepted.',
  NO_ACCEPTED_BOOKING: 'No passenger has been accepted on this ride yet.',
  REQUEST_EXPIRED: 'This request expired before it was answered.',
  OWN_RIDE: 'A driver cannot book their own ride.',
  TOO_MANY_PENDING_REQUESTS: 'This passenger has too many requests waiting.',
  ROUTE_DOES_NOT_MATCH: 'The ride does not pass close enough to the pick-up and drop-off.',
  ALREADY_ARRIVED: 'The arrival was already recorded.',
  NOT_ARRIVED_YET: 'The driver has not marked the arrival yet.',
  NOT_ON_BOARD: 'This passenger is not on board.',
  TOO_FAR_FROM_PICKUP: 'The driver is too far from the pick-up point.',
  START_WINDOW_CLOSED: 'The ride can be started only shortly before and after its departure time.',
  LOCATION_PERMISSION_REQUIRED: 'The driver’s phone has not allowed location access.',
  NO_LOCATION_YET: 'The driver has not shared a location yet.',
  // maps and places
  NO_ROUTE: 'No road route was found between these points.',
  OUTSIDE_JORDAN: 'The location must be inside Jordan.',
  ROUTING_UNAVAILABLE: 'The routing service is not available. Try again in a moment.',
  GEOCODING_UNAVAILABLE: 'The address service is not available. Try again in a moment.',
  TILES_UNAVAILABLE: 'The map tiles are not available right now.',
  // dates, ranges and broadcasts
  DATE_OUT_OF_RANGE: 'The date is outside the allowed range.',
  INVALID_RANGE: 'The start date must not be after the end date.',
  BROADCAST_TOO_LATE: 'Maintenance must be announced at least 24 hours before it starts.',
  // one-time codes (the phone sign-in; the website never asks for one)
  OTP_INVALID_OR_EXPIRED: 'The code is wrong or has expired.',
  OTP_TOO_MANY_ATTEMPTS: 'Too many wrong codes.',
  OTP_RESEND_TOO_SOON: 'A code was sent a moment ago. Wait before asking for another.',
  OTP_LIMIT_15MIN: 'Too many codes requested. Try again in a few minutes.',
  OTP_LIMIT_DAY: 'The daily limit of codes was reached.',
  OTP_SEND_FAILED: 'The code could not be sent.',
  // database-level refusals
  CONFLICT: 'This conflicts with something that already exists (a duplicate).',
  INVALID_STATE: 'The data is not in a state that allows this.',
  IMMUTABLE: 'This record can never be changed.',
};

/** The error codes whose server message carries a detail worth showing after the text (the exact reason, a name, a number). */
const SHOW_SERVER_MESSAGE = new Set(['VALIDATION_FAILED', 'NOT_FOUND', 'ITEM_CHANGED', 'FORBIDDEN', 'INVALID_STATE', 'CONFLICT', 'INTERNAL_ERROR']);

/** The text to show for any failure: the table's text for an ApiError (plus the server's detail for the codes above), a plain text otherwise. */
export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return CLIENT_ERROR_TEXTS.UNEXPECTED_RESPONSE;
  const base = (CLIENT_ERROR_TEXTS as Record<string, string>)[error.code] ?? ADMIN_ERROR_TEXTS[error.code];
  if (base === undefined) return error.message || CLIENT_ERROR_TEXTS.UNEXPECTED_RESPONSE;
  return SHOW_SERVER_MESSAGE.has(error.code) && error.message && error.message !== base ? `${base} (${error.message})` : base;
}
