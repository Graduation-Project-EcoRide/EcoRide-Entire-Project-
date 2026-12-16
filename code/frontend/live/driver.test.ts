/**
 * Live, integration Phase 5: the driver calls (src/api/driver.ts) against the real backend. The documents are real files
 * written to a temporary folder and sent through the same `new File(uri)` the app uses (live/stubs/expo-file-system.js
 * reads them). Verification is played by the admin API.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import * as auth from "../src/api/auth";
import { ApiError, apiRequest, setAuthToken } from "../src/api/client";
import { applyAsDriver, changeVehicle, getDriverProfile, renewDocuments } from "../src/api/driver";
import { getPublicSettings } from "../src/api/settings";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = {
  baseUrl: string;
  otp: { lastCode: (phone: string) => string | null };
  post: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: unknown } }>;
  stop: () => Promise<void>;
};
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  adminLogin: (stack: Stack, username: string) => Promise<string>;
  PNG: Buffer;
  PDF: Buffer;
  JPEG: Buffer;
};

let stack: Stack;
let folder: string;
let counter = 0;
let plateCounter = 0;

const file = (name: string, bytes: Buffer) => {
  const target = path.join(folder, name);
  fs.writeFileSync(target, bytes);
  return { uri: pathToFileURL(target).href };
};
const plate = () => `LV-${++plateCounter}`;
const vehicle = (overrides: Partial<{ plateNumber: string; vehicleModel: string }> = {}) => ({
  plateNumber: overrides.plateNumber ?? plate(),
  vehicleModel: overrides.vehicleModel ?? "Kia EV6",
  vehicleColor: "Green",
  vehicleType: "electric" as const,
  seatCapacity: 4,
});
const application = (expiry = "2031-05-01") => ({
  vehicle: vehicle(),
  drivingLicence: file("driving.png", e2e.PNG),
  drivingLicenceExpiry: expiry,
  vehicleLicence: file("vehicle.pdf", e2e.PDF),
  vehicleLicenceExpiry: "2031-06-01",
  insurance: file("insurance.jpg", e2e.JPEG),
});

async function newUser() {
  const mobile = `07913405${String(++counter).padStart(2, "0")}`;
  await auth.register("Driver Tester", mobile, "Passw0rd1");
  const code = stack.otp.lastCode(`+962${mobile.slice(1)}`);
  if (!code) throw new Error("no code was sent");
  const session = await auth.verifyRegistration(mobile, code);
  setAuthToken(session.token);
  return session;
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

async function eventually<T>(take: () => T | undefined): Promise<T> {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const value = take();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting for the server");
}

const verification = async () => e2e.adminLogin(stack, "verification");
const decide = async (driverId: number, decision: "approve" | "reject", body: unknown = {}) =>
  stack.post(await verification(), `/admin/verification/items/${driverId}/${decision}`, body);

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "ecoride-docs-"));
});

afterEach(() => {
  disconnectSocket();
  setAuthToken(null);
});

afterAll(async () => {
  await stack?.stop();
  if (folder) fs.rmSync(folder, { recursive: true, force: true });
});

describe("live: the driver application (Phase 5)", () => {
  it("the public settings (for a signed-in user) carry the driver's wallet minimum", async () => {
    await newUser();
    expect((await getPublicSettings()).driverMinBalance).toMatch(/^\d+\.\d{2}$/);
  });

  it("a user who never applied has no driver profile", async () => {
    await newUser();
    expect(await getDriverProfile()).toBeNull();
  });

  it("an application with a PNG, a PDF and a JPEG is pending; sending it again is refused", async () => {
    const session = await newUser();
    const profile = await applyAsDriver(application());
    expect(profile).toMatchObject({ status: "pending", pendingItem: "application" });
    expect(profile.documents.map((document) => document.type).sort()).toEqual(["driving_licence", "insurance", "vehicle_licence"]);
    expect(profile.documents.find((document) => document.type === "driving_licence")?.expiryDate).toBe("2031-05-01");
    expect((await getDriverProfile())?.status).toBe("pending");
    expect((await refused(applyAsDriver(application()))).code).toBe("ALREADY_APPLIED");
    expect(session.user.id).toBeGreaterThan(0);
  });

  it("Verification approves: DRIVER_APPROVED arrives on the socket and the role switch works", async () => {
    const session = await newUser();
    connectSocket(session.token);
    await eventually(() => (getSocket()?.connected ? true : undefined));
    const received: { type: string }[] = [];
    getSocket()?.on("notification", (note: { type: string }) => received.push(note));
    await applyAsDriver(application());
    expect((await decide(session.user.id, "approve")).status).toBe(200);
    await eventually(() => received.find((item) => item.type === "DRIVER_APPROVED"));
    expect((await getDriverProfile())?.status).toBe("approved");
    const mode = (await apiRequest("patch", "/me/mode", { body: { mode: "driver" } })).data;
    expect(mode.lastMode).toBe("driver");
  });

  it("a rejected application shows its reasons and may be sent again", async () => {
    const session = await newUser();
    await applyAsDriver(application());
    expect((await decide(session.user.id, "reject", { reasonCode: "DOCUMENT_UNREADABLE" })).status).toBe(200);
    const profile = await getDriverProfile();
    expect(profile?.status).toBe("rejected");
    expect(profile?.documents.some((document) => document.status === "rejected" && document.rejectReason?.startsWith("DOCUMENT_UNREADABLE"))).toBe(true);
    expect((await applyAsDriver(application())).status).toBe("pending");
  });

  it("an expired licence and a plate already in use are refused with their codes", async () => {
    await newUser();
    expect((await refused(applyAsDriver(application("2020-01-01")))).code).toBe("DOCUMENT_EXPIRED");
    const first = await newUser();
    const taken = vehicle({ plateNumber: "LV-TAKEN" });
    await applyAsDriver({ ...application(), vehicle: taken });
    expect(first.user.id).toBeGreaterThan(0);
    await newUser();
    expect((await refused(applyAsDriver({ ...application(), vehicle: taken }))).code).toBe("PLATE_ALREADY_REGISTERED");
  });

  it("an approved driver's renewal and vehicle change wait for review one at a time", async () => {
    const session = await newUser();
    await applyAsDriver(application());
    await decide(session.user.id, "approve");

    const renewed = await renewDocuments({ drivingLicence: { upload: file("driving2.png", e2e.PNG), expiry: "2032-01-01" } });
    expect(renewed.pendingItem).toBe("renewal");
    const blocked = await refused(
      changeVehicle({ vehicle: vehicle(), vehicleLicence: file("vehicle2.pdf", e2e.PDF), vehicleLicenceExpiry: "2032-01-01", insurance: file("insurance2.jpg", e2e.JPEG) }),
    );
    expect(blocked.status).toBeGreaterThanOrEqual(400);
    expect((await refused(renewDocuments({ drivingLicence: { upload: file("driving3.png", e2e.PNG), expiry: "2032-02-01" } }))).code).toBe("RENEWAL_ALREADY_PENDING");

    expect((await decide(session.user.id, "approve")).status).toBe(200);
    const changed = await changeVehicle({
      vehicle: vehicle({ vehicleModel: "Tesla Model 3" }),
      vehicleLicence: file("vehicle3.pdf", e2e.PDF),
      vehicleLicenceExpiry: "2032-01-01",
      insurance: file("insurance3.jpg", e2e.JPEG),
    });
    expect(changed.pendingItem).toBe("vehicle_change");
    expect(changed.pendingVehicle?.model).toBe("Tesla Model 3");
    expect(changed.vehicle.model).toBe("Kia EV6");
    expect((await decide(session.user.id, "approve")).status).toBe(200);
    const after = await getDriverProfile();
    expect(after).toMatchObject({ status: "approved", pendingItem: null, pendingVehicle: null });
    expect(after?.vehicle.model).toBe("Tesla Model 3");
  });
});
