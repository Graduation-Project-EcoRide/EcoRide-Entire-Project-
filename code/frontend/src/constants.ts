// One-time codes (NFR03): 5 digits, a new code after 60 s, valid for 5 minutes. The backend tells the real wait
// (`resendAfterSec`); these are the defaults until it answers.
export const OTP_CODE_LENGTH = 5;
export const OTP_RESEND_SECONDS = 60;
export const OTP_EXPIRY_SECONDS = 300;

// Client-side input rules. They match the backend (code/backend/src/routes/auth.routes.js and src/lib/validate.js), so
// the app refuses exactly what the server would refuse (docs/INTEGRATION_ROADMAP.md, D1). Login only checks that a
// password was typed; a NEW password (sign-up, reset) is 8-64 characters with at least one letter and one digit.
export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 100;
export const NEW_PASSWORD_MIN_LENGTH = 8;
export const NEW_PASSWORD_MAX_LENGTH = 64;
export const LOGIN_PASSWORD_MAX_LENGTH = 72;
/** A support request's description, at most (D5; the backend's rule). */
export const SUPPORT_TEXT_MAX_LENGTH = 5000;

export const CHAT_MAX_LENGTH = 1000;

// Money limits of the backend (code/backend/src/routes/wallet.routes.js), in cents.
export const TOPUP_MIN_CENTS = 100;
export const TOPUP_MAX_CENTS = 50000;
export const WITHDRAWAL_MAX_CENTS = 999999;


/** A ride may leave 90 minutes to 7 days from now (backend: departure window, FR14). */
export const RIDE_MIN_LEAD_MS = 90 * 60 * 1000;
export const RIDE_MAX_LEAD_MS = 7 * 24 * 60 * 60 * 1000;
/** The most stops a ride may have (backend MAX_STOPS). */
export const MAX_RIDE_STOPS = 5;
