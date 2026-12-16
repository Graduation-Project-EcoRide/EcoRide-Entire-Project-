import { ApiError } from "../../api/client";
import { OTP_RESEND_SECONDS } from "../../constants";

/** The phone fields' placeholder: a Jordanian mobile in its local form (the backend also accepts +9627...). */
export const PHONE_PLACEHOLDER = "07X XXX XXXX";

/** The seconds to wait before asking for another code: the backend's `retryAfterSec` when it said "too soon". */
export function retryAfter(error: unknown): number {
  const seconds = error instanceof ApiError ? (error.details as { retryAfterSec?: number } | null)?.retryAfterSec : undefined;
  return typeof seconds === "number" ? seconds : OTP_RESEND_SECONDS;
}

/** "Too soon" means a code was sent less than a minute ago and is still valid: the OTP screen can open anyway. */
export const isResendTooSoon = (error: unknown): boolean => error instanceof ApiError && error.code === "OTP_RESEND_TOO_SOON";
