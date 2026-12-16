/** The signed-in user's own account: profile, photo, role, password, phone and deletion (backend phase B7, FR25, UC-07, UC-23). */
import { File } from "expo-file-system";
import { apiRequest } from "./client";
import type { AuthSession, User } from "./auth";

export async function updateName(fullName: string): Promise<User> {
  return (await apiRequest("patch", "/me", { body: { fullName } })).data;
}

/**
 * Sends the picked image (a file:// address from the image picker). Expo's fetch cannot send the old
 * `{ uri, name, type }` file object of React Native; a `File` from expo-file-system is read and sent as the form part.
 */
export async function uploadPhoto(uri: string): Promise<void> {
  const form = new FormData();
  form.append("photo", new File(uri) as unknown as Blob);
  await apiRequest("put", "/me/photo", { form });
}

export async function removePhoto(): Promise<void> {
  await apiRequest("delete", "/me/photo");
}

/** The backend keeps the mode; it refuses `driver` unless the user is an approved (or suspended) driver. */
export async function setMode(mode: "passenger" | "driver"): Promise<User> {
  return (await apiRequest("patch", "/me/mode", { body: { mode } })).data;
}

/** Changes the password and returns the new token: every older token stops working. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<string> {
  return (await apiRequest("post", "/me/password", { body: { currentPassword, newPassword } })).data.token;
}

/** Sends a code to the NEW number; returns the seconds to wait before another. */
export async function requestPhoneChange(newPhone: string, password: string): Promise<number | undefined> {
  return (await apiRequest("post", "/me/phone/otp", { body: { newPhone, password } })).data.resendAfterSec;
}

/** Confirms the code; returns a new session (every older token stops working). */
export async function confirmPhoneChange(newPhone: string, code: string): Promise<AuthSession> {
  return (await apiRequest("post", "/me/phone", { body: { newPhone, code } })).data;
}

export async function requestDeletionCode(password: string): Promise<number | undefined> {
  return (await apiRequest("post", "/me/deletion/otp", { body: { password } })).data.resendAfterSec;
}

export async function deleteAccount(code: string): Promise<void> {
  await apiRequest("delete", "/me", { body: { code } });
}

/** Ends every session of this user, on every device. */
export async function logoutEverywhere(): Promise<void> {
  await apiRequest("post", "/auth/logout-all");
}
