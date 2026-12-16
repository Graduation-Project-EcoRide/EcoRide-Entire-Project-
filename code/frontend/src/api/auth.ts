/**
 * Sign-up, sign-in, login unlock, password reset, logout and the signed-in user (backend phases B4, B5, B7).
 * Phones may be sent in any form the backend accepts; it stores and returns +9627XXXXXXXX.
 */
import { apiRequest } from "./client";
import type { components } from "./generated/schema";

export type User = components["schemas"]["User"];
export type AuthSession = components["schemas"]["AuthSessionResponse"]["data"];
type OtpPurpose = "register" | "password_reset" | "login_unlock";

/** Creates the unverified account and sends a code. Returns the seconds to wait before a resend. */
export async function register(fullName: string, phone: string, password: string): Promise<number> {
  const answer = await apiRequest("post", "/auth/register", { body: { fullName, phone, password } });
  return answer.data.resendAfterSec;
}

export async function verifyRegistration(phone: string, code: string): Promise<AuthSession> {
  return (await apiRequest("post", "/auth/register/verify", { body: { phone, code } })).data;
}

export async function resendOtp(phone: string, purpose: OtpPurpose): Promise<number> {
  return (await apiRequest("post", "/auth/otp/resend", { body: { phone, purpose } })).data.resendAfterSec;
}

export async function login(phone: string, password: string): Promise<AuthSession> {
  return (await apiRequest("post", "/auth/login", { body: { phone, password } })).data;
}

export async function unlockLogin(phone: string, code: string): Promise<void> {
  await apiRequest("post", "/auth/login/unlock", { body: { phone, code } });
}

/** Sends a reset code if an active account has this phone; the answer is the same either way (F29). */
export async function forgotPassword(phone: string): Promise<number> {
  return (await apiRequest("post", "/auth/password/forgot", { body: { phone } })).data.resendAfterSec;
}

export async function resetPassword(phone: string, code: string, newPassword: string): Promise<void> {
  await apiRequest("post", "/auth/password/reset", { body: { phone, code, newPassword } });
}

/** Ends this device's session on the server (it also forgets the device's push token). */
export async function logout(): Promise<void> {
  await apiRequest("post", "/auth/logout", { ignoreUnauthorized: true });
}

export async function getMe(token?: string): Promise<User> {
  return (await apiRequest("get", "/me", token === undefined ? {} : { token })).data;
}
