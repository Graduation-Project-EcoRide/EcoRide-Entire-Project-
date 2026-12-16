/**
 * Live, integration Phase 3: the account calls (src/api/me.ts) against the real backend. Users are registered here
 * unless a test needs a seed one (+962791000003 Sara has money in her wallet; +962791000001 Layla is an approved driver).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import * as auth from "../src/api/auth";
import { ApiError, apiRequest, authorizationHeader, serverOrigin, setAuthToken } from "../src/api/client";
import * as me from "../src/api/me";

type Stack = {
  baseUrl: string;
  otp: { lastCode: (phone: string) => string | null };
  clock: { advance: (ms: number) => void };
  stop: () => Promise<void>;
};
// The backend's helpers (CommonJS, outside this project): loaded at run time, not bundled.
const e2e = require("../../backend/tests/helpers/e2e") as { startStack: () => Promise<Stack>; PNG: Buffer };

let stack: Stack;
let counter = 0;

const codeFor = (phone: string): string => {
  const value = stack.otp.lastCode(phone);
  if (!value) throw new Error(`no code was sent to ${phone}`);
  return value;
};

/** A fresh, verified user, signed in (the client sends its token). */
async function newUser(password = "Passw0rd1") {
  const mobile = `07912302${String(++counter).padStart(2, "0")}`;
  const phone = `+962${mobile.slice(1)}`;
  await auth.register("Account Tester", mobile, password);
  const session = await auth.verifyRegistration(mobile, codeFor(phone));
  setAuthToken(session.token);
  return { ...session, mobile, phone, password };
}

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

const photoForm = (bytes: Buffer, type: string) => {
  const form = new FormData();
  form.append("photo", new Blob([new Uint8Array(bytes)], { type }), "photo");
  return form;
};

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});

afterEach(() => setAuthToken(null));

afterAll(async () => {
  await stack?.stop();
});

describe("live: the account (Phase 3)", () => {
  it("changes the name and keeps it", async () => {
    await newUser();
    const updated = await me.updateName("Nora Live");
    expect(updated.fullName).toBe("Nora Live");
    expect((await auth.getMe()).fullName).toBe("Nora Live");
  });

  it("uploads a photo and loads it with the Authorization header and a version query; removes it", async () => {
    const user = await newUser();
    await apiRequest("put", "/me/photo", { form: photoForm(e2e.PNG, "image/png") });
    const photoUrl = (await auth.getMe()).photoUrl;
    expect(photoUrl).toBe(`/api/v1/users/${user.user.id}/photo`);
    const response = await fetch(`${serverOrigin()}${photoUrl}?v=3`, { headers: authorizationHeader() });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/png");
    expect(Buffer.from(await response.arrayBuffer()).equals(e2e.PNG)).toBe(true);
    const withoutToken = await fetch(`${serverOrigin()}${photoUrl}`);
    expect(withoutToken.status).toBe(401);
    await me.removePhoto();
    expect((await auth.getMe()).photoUrl).toBeNull();
  });

  it("refuses a file that is not a JPEG or PNG, whatever its label says", async () => {
    await newUser();
    const error = await refused(apiRequest("put", "/me/photo", { form: photoForm(Buffer.from("GIF89a-not-an-image"), "image/png") }));
    expect([error.status, error.code]).toEqual([415, "UNSUPPORTED_FILE_TYPE"]);
  });

  it("changes the password: the old token stops working, the new one works, and so does logging in", async () => {
    const user = await newUser();
    const newToken = await me.changePassword(user.password, "NewPassw0rd");
    expect((await refused(auth.getMe(user.token))).code).toBe("UNAUTHENTICATED");
    expect((await auth.getMe(newToken)).id).toBe(user.user.id);
    expect((await auth.login(user.mobile, "NewPassw0rd")).user.id).toBe(user.user.id);
    expect((await refused(auth.login(user.mobile, user.password))).code).toBe("INVALID_CREDENTIALS");
  });

  it("refuses a wrong current password with INVALID_PASSWORD", async () => {
    await newUser();
    expect((await refused(me.changePassword("not-the-password", "NewPassw0rd"))).code).toBe("INVALID_PASSWORD");
  });

  it("changes the phone number with a code sent to the new number; the old token stops working", async () => {
    const user = await newUser();
    const newMobile = `07912303${String(counter).padStart(2, "0")}`;
    const newPhone = `+962${newMobile.slice(1)}`;
    await me.requestPhoneChange(newMobile, user.password);
    const session = await me.confirmPhoneChange(newMobile, codeFor(newPhone));
    expect(session.user.phone).toBe(newPhone);
    expect((await refused(auth.getMe(user.token))).code).toBe("UNAUTHENTICATED");
    expect((await auth.getMe(session.token)).phone).toBe(newPhone);
  });

  it("refuses a phone change to the same number or with a wrong password", async () => {
    const user = await newUser();
    expect((await refused(me.requestPhoneChange(user.mobile, user.password))).code).toBe("SAME_PHONE");
    expect((await refused(me.requestPhoneChange("0791230999", "wrong-password1"))).code).toBe("INVALID_PASSWORD");
  });

  it("deletes a fresh account with a code; the phone can no longer log in", async () => {
    const user = await newUser();
    stack.clock.advance(61_000); // the backend sends one code per phone per minute, registration's included
    await me.requestDeletionCode(user.password);
    await me.deleteAccount(codeFor(user.phone));
    expect((await refused(auth.login(user.mobile, user.password))).code).toBe("INVALID_CREDENTIALS");
  });

  it("refuses to delete an account with money in the wallet (a seed user)", async () => {
    const sara = await auth.login("0791000003", "Test@1234");
    setAuthToken(sara.token);
    let error: ApiError;
    try {
      await me.requestDeletionCode("Test@1234");
      error = await refused(me.deleteAccount(codeFor("+962791000003")));
    } catch (thrown) {
      if (!(thrown instanceof ApiError)) throw thrown;
      error = thrown;
    }
    expect(["WALLET_NOT_EMPTY", "ACCOUNT_HAS_ACTIVE_ITEMS", "NEGATIVE_BALANCE"]).toContain(error.code);
  });

  it("the role switch: a new user is refused, an approved driver switches and the mode is kept", async () => {
    await newUser();
    expect((await refused(me.setMode("driver"))).code).toBe("DRIVER_NOT_APPROVED");
    const layla = await auth.login("0791000001", "Test@1234");
    setAuthToken(layla.token);
    expect((await me.setMode("passenger")).lastMode).toBe("passenger");
    expect((await me.setMode("driver")).lastMode).toBe("driver");
    expect((await auth.getMe()).lastMode).toBe("driver");
  });

  it("logs out on every device: the token stops working", async () => {
    const user = await newUser();
    await me.logoutEverywhere();
    expect((await refused(auth.getMe(user.token))).code).toBe("UNAUTHENTICATED");
  });
});
