/**
 * Live, integration Phase 1: the app's sign-in calls (src/api/auth.ts) against the real backend.
 * The stack is the backend's own end-to-end stack on ecoride_test; `stop()` rebuilds that database.
 * Seed users: +962791000003 (Sara Khalil), +962791000004, +962791000005, password Test@1234.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as auth from "../src/api/auth";
import { ApiError, setAuthToken } from "../src/api/client";

// The backend's helper (CommonJS, outside this project): loaded at run time, not bundled.
const { startStack } = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<{ baseUrl: string; otp: { lastCode: (phone: string) => string | null }; stop: () => Promise<void> }>;
};

let stack: Awaited<ReturnType<typeof startStack>>;

const code = (phone: string): string => {
  const value = stack.otp.lastCode(phone);
  if (!value) throw new Error(`no code was sent to ${phone}`);
  return value;
};

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

beforeAll(async () => {
  stack = await startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});

afterAll(async () => {
  setAuthToken(null);
  await stack?.stop();
});

describe("live: sign-in (Phase 1)", () => {
  it("registers with a code, verifies it and reads the new user", async () => {
    const phone = "0791230001";
    expect(await auth.register("Live Tester", phone, "Passw0rd1")).toBe(60);
    const session = await auth.verifyRegistration(phone, code("+962791230001"));
    expect(session.user).toMatchObject({ fullName: "Live Tester", phone: "+962791230001", status: "active", lastMode: "passenger" });
    const me = await auth.getMe(session.token);
    expect(me.id).toBe(session.user.id);
  });

  it("refuses a wrong registration code with OTP_INVALID_OR_EXPIRED", async () => {
    await auth.register("Wrong Code", "0791230002", "Passw0rd1");
    const real = code("+962791230002");
    const error = await refused(auth.verifyRegistration("0791230002", real === "11111" ? "22222" : "11111"));
    expect([error.status, error.code]).toEqual([422, "OTP_INVALID_OR_EXPIRED"]);
  });

  it("logs a seed user in and refuses a registered phone at sign-up", async () => {
    const session = await auth.login("+962791000003", "Test@1234");
    expect(session.user.fullName).toBe("Sara Khalil");
    const error = await refused(auth.register("Someone", "0791000003", "Passw0rd1"));
    expect(error.code).toBe("PHONE_ALREADY_REGISTERED");
  });

  it("locks sign-in after 5 wrong passwords, unlocks it with a code, then logs in", async () => {
    const phone = "+962791000004";
    let last: ApiError | null = null;
    for (let i = 0; i < 5; i++) last = await refused(auth.login(phone, "wrong-password1"));
    expect([last?.status, last?.code]).toEqual([423, "LOGIN_LOCKED"]);
    await auth.resendOtp(phone, "login_unlock");
    await auth.unlockLogin(phone, code(phone));
    expect((await auth.login(phone, "Test@1234")).user.phone).toBe(phone);
  });

  it("resets a forgotten password with the code; the old password stops working", async () => {
    const phone = "+962791000005";
    await auth.forgotPassword(phone);
    await auth.resetPassword(phone, code(phone), "NewPassw0rd");
    expect((await auth.login(phone, "NewPassw0rd")).user.phone).toBe(phone);
    expect((await refused(auth.login(phone, "Test@1234"))).code).toBe("INVALID_CREDENTIALS");
  });

  it("refuses a bad token with UNAUTHENTICATED and logs a session out", async () => {
    expect((await refused(auth.getMe("not-a-token"))).code).toBe("UNAUTHENTICATED");
    const session = await auth.login("+962791000003", "Test@1234");
    setAuthToken(session.token);
    await auth.logout();
    setAuthToken(null);
  });
});
