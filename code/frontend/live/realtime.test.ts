/**
 * Live, integration Phase 2: the app's socket connection (src/realtime/socket.ts) against the real backend.
 * Each test uses a user registered here, so it does not depend on what earlier runs left in ecoride_test.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import * as auth from "../src/api/auth";
import { setAuthToken, setUnauthorizedHandler, withTokenRotation } from "../src/api/client";
import * as me from "../src/api/me";
import { getPublicSettings } from "../src/api/settings";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = {
  baseUrl: string;
  otp: { lastCode: (phone: string) => string | null };
  deps: { notifier: { dispatch: (items: unknown[]) => unknown } };
  post: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: { id: number } } }>;
  put: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: { previous: string } } }>;
  upload: (method: string, token: string, path: string, fields?: Record<string, string>, files?: Record<string, Buffer>) => Promise<{ status: number; body: { data: { id: number } } }>;
  stop: () => Promise<void>;
};
// The backend's helpers (CommonJS, outside this project): loaded at run time, not bundled.
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  adminLogin: (stack: Stack, username: string) => Promise<string>;
  PNG: Buffer;
};

let stack: Stack;
let counter = 0;

async function newUser() {
  const mobile = `07912301${String(++counter).padStart(2, "0")}`;
  await auth.register("Realtime Tester", mobile, "Passw0rd1");
  const code = stack.otp.lastCode(`+962${mobile.slice(1)}`);
  if (!code) throw new Error("no code was sent");
  return auth.verifyRegistration(mobile, code);
}

/** Waits (up to 5 s) until `take()` returns something. */
async function eventually<T>(take: () => T | undefined): Promise<T> {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const value = take();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for the server");
}

function collect(event: string): unknown[] {
  const received: unknown[] = [];
  getSocket()?.on(event, (payload: unknown) => received.push(payload));
  return received;
}

const connected = () => eventually(() => (getSocket()?.connected ? true : undefined));

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});

afterEach(() => {
  disconnectSocket();
  setUnauthorizedHandler(null);
  setAuthToken(null);
});

afterAll(async () => {
  await stack?.stop();
});

describe("live: the socket connection (Phase 2)", () => {
  it("connects with the token and receives a notification sent by the server", async () => {
    const { token, user } = await newUser();
    connectSocket(token);
    await connected();
    const received = collect("notification");
    await stack.deps.notifier.dispatch([{ to: "user", userId: user.id, type: "TEST_NOTIFICATION", params: {} }]);
    const first = (await eventually(() => received[0])) as { type: string; at: string };
    expect(first.type).toBe("TEST_NOTIFICATION");
    expect(Number.isNaN(Date.parse(first.at))).toBe(false);
  });

  it("receives TOPUP_REJECTED with its reason when Finance rejects the user's top-up", async () => {
    const { token } = await newUser();
    connectSocket(token);
    await connected();
    const received = collect("notification");
    const submitted = await stack.upload(
      "post",
      token,
      "/wallet/topups",
      { amount: "5.00", cliqReference: "LIVE-PH2-1", transferAt: new Date(Date.now() - 3600_000).toISOString() },
      { proof: e2e.PNG },
    );
    expect(submitted.status).toBe(201);
    const finance = await e2e.adminLogin(stack, "finance");
    const rejected = await stack.post(finance, `/admin/finance/topups/${submitted.body.data.id}/reject`, { reasonCode: "AMOUNT_MISMATCH", note: "The transfer was 4.00 JOD" });
    expect(rejected.status).toBe(200);
    const note = (await eventually(() => received.find((item) => (item as { type: string }).type === "TOPUP_REJECTED"))) as { params: { reason: string } };
    expect(note.params.reason).toContain("AMOUNT_MISMATCH");
  });

  it("a token the server refuses is reported as an ended session", async () => {
    let reported = 0;
    setUnauthorizedHandler(() => reported++);
    setAuthToken("not-a-token"); // as the app does: the session's token is the one the socket uses
    connectSocket("not-a-token");
    await eventually(() => (reported > 0 ? true : undefined));
    expect(reported).toBe(1);
  });

  it("when the session is revoked on the server, the socket closes, reconnects, is refused and the session ends", async () => {
    const { token } = await newUser();
    let reported = 0;
    setUnauthorizedHandler(() => reported++);
    setAuthToken(token);
    connectSocket(token);
    await connected();
    expect((await stack.post(token, "/auth/logout-all")).status).toBe(204);
    await eventually(() => (reported > 0 ? true : undefined));
    expect(reported).toBe(1);
  });

  it("a password change while connected keeps the session: the old socket is refused, a new one opens with the new token", async () => {
    const { token } = await newUser();
    setAuthToken(token);
    let reported = 0;
    setUnauthorizedHandler(() => reported++);
    connectSocket(token);
    await connected();
    // what ChangePasswordScreen does: the server closes this socket and revokes the old token before it answers
    await withTokenRotation(async () => {
      const newToken = await me.changePassword("Passw0rd1", "NewPassw0rd1");
      setAuthToken(newToken);
      connectSocket(newToken);
    });
    await connected();
    await new Promise((resolve) => setTimeout(resolve, 1500)); // any late refusal of the old token would come now
    expect(reported).toBe(0);
    expect(getSocket()?.connected).toBe(true);
  });

  it("F58: when the Super Admin changes a setting the signed-in app hears settings:updated and reads the new value without signing in again", async () => {
    const { token } = await newUser();
    setAuthToken(token);
    connectSocket(token);
    await connected();
    const received = collect("settings:updated");
    const before = await getPublicSettings();
    const superAdmin = await e2e.adminLogin(stack, "super");
    const changed = await stack.put(superAdmin, "/admin/settings/rate_per_km_electric", { value: "0.031", reason: "Live test" });
    expect(changed.status).toBe(200);
    const event = (await eventually(() => received[0])) as { key: string };
    expect(event.key).toBe("rate_per_km_electric");
    const after = await getPublicSettings();
    expect(before.ratesPerKm.electric).not.toBe("0.031");
    expect(after.ratesPerKm.electric).toBe("0.031");
    await stack.put(superAdmin, "/admin/settings/rate_per_km_electric", { value: changed.body.data.previous, reason: "Live test: put it back" });
  });
});
