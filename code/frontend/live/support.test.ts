/**
 * Live, integration Phase 11: safety and support (src/api/support.ts) against the real backend: SOS, a ticket with a PDF and its
 * notifications, a resolution by Support, and a cash dispute without a booking.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { createTicket, getTicket, myTickets, sendSos } from "../src/api/support";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = { baseUrl: string; post: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: unknown } }>; stop: () => Promise<void> };
type User = { id: number; token: string };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  createRide: (stack: Stack, driver: User, options?: object) => Promise<{ id: number }>;
  findAndRequest: (stack: Stack, passenger: User, ride: { id: number }) => Promise<{ id: number }>;
  accept: (stack: Stack, driver: User, bookingId: number) => Promise<unknown>;
  adminLogin: (stack: Stack, username: string) => Promise<string>;
  PDF: Buffer;
};

let stack: Stack;
let folder: string;
const as = (user: User) => setAuthToken(user.token);

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

async function heard(user: User, type: string, trigger: () => Promise<unknown>) {
  connectSocket(user.token);
  await new Promise<void>((resolve) => {
    const socket = getSocket();
    if (socket?.connected) resolve();
    else socket?.on("connect", () => resolve());
  });
  const seen: string[] = [];
  getSocket()?.on("notification", (event: { type: string }) => seen.push(event.type));
  await trigger();
  const end = Date.now() + 5000;
  while (!seen.includes(type) && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  disconnectSocket();
  return seen.includes(type);
}

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "ecoride-support-"));
});
afterEach(() => {
  disconnectSocket();
  setAuthToken(null);
});
afterAll(async () => {
  await stack?.stop();
  if (folder) fs.rmSync(folder, { recursive: true, force: true });
});

describe("live: safety and support (Phase 11)", () => {
  it("an SOS of an accepted booking opens a high-priority ticket; a second press is the same ticket; no live booking is refused", async () => {
    const driver = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Sos Driver"));
    await e2e.topUp(stack, driver, "20.00");
    const passenger = await e2e.registerUser(stack, "Sos Passenger");
    await e2e.topUp(stack, passenger, "10.00");
    const ride = await e2e.createRide(stack, driver);
    const booking = await e2e.findAndRequest(stack, passenger, ride);
    await e2e.accept(stack, driver, booking.id);
    as(passenger);
    const first = await sendSos({ bookingId: booking.id, lng: 35.9, lat: 31.95, occurredAt: new Date().toISOString() });
    const again = await sendSos({ bookingId: booking.id, occurredAt: new Date().toISOString() });
    expect(again.ticketId).toBe(first.ticketId);
    const ticket = await getTicket(first.ticketId);
    expect(ticket).toMatchObject({ category: "sos", priority: "high" });
    const stranger = await e2e.registerUser(stack, "No Booking");
    as(stranger);
    expect((await refused(sendSos({ bookingId: booking.id, occurredAt: new Date().toISOString() }))).status).toBe(422);
  });

  it("a ticket with a PDF: TICKET_RECEIVED, listed; Support resolves it: TICKET_RESOLVED with the resolution", async () => {
    const user = await e2e.registerUser(stack, "Ticket User");
    const file = path.join(folder, "receipt.pdf");
    fs.writeFileSync(file, e2e.PDF);
    as(user);
    let id = 0;
    expect(
      await heard(user, "TICKET_RECEIVED", async () => {
        id = (await createTicket({ category: "payment_issue", description: "Charged twice", evidenceUri: pathToFileURL(file).href })).id;
      }),
    ).toBe(true);
    expect((await myTickets()).map((ticket) => ticket.id)).toContain(id);
    const support = await e2e.adminLogin(stack, "support");
    expect(await heard(user, "TICKET_RESOLVED", () => stack.post(support, `/admin/support/tickets/${id}/resolve`, { resolution: "Refunded" }))).toBe(true);
    as(user);
    expect(await getTicket(id)).toMatchObject({ status: "resolved", resolution: "Refunded" });
  });

  it("a cash dispute without a booking is refused BOOKING_REQUIRED", async () => {
    const user = await e2e.registerUser(stack, "Dispute User");
    as(user);
    expect((await refused(createTicket({ category: "cash_dispute", description: "Not paid" }))).code).toBe("BOOKING_REQUIRED");
  });
});
