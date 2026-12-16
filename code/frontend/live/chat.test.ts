/**
 * Live, integration Phase 8: the chat of an accepted booking (src/api/chat.ts) against the real backend: both people exchange messages
 * and hear each other's `chat:message`, a stranger gets 404, and boarding closes the chat. Starting the ride and boarding are
 * done with the backend's own end-to-end helpers (the trip screens come in Phase 9).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { loadChat, sendMessage } from "../src/api/chat";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = { baseUrl: string; stop: () => Promise<void> };
type User = { id: number; token: string };
type Ride = { id: number };
type Booking = { id: number };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  createRide: (stack: Stack, driver: User, options?: object) => Promise<Ride>;
  findAndRequest: (stack: Stack, passenger: User, ride: Ride) => Promise<Booking>;
  accept: (stack: Stack, driver: User, bookingId: number) => Promise<unknown>;
  startRide: (stack: Stack, driver: User, ride: Ride) => Promise<unknown>;
  boardPassenger: (stack: Stack, driver: User, bookingId: number) => Promise<void>;
};

let stack: Stack;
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

/** A driver with an accepted passenger. */
async function accepted() {
  const driver = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Chat Driver"));
  await e2e.topUp(stack, driver, "20.00");
  const passenger = await e2e.registerUser(stack, "Chat Passenger");
  await e2e.topUp(stack, passenger, "10.00");
  const ride = await e2e.createRide(stack, driver);
  const booking = await e2e.findAndRequest(stack, passenger, ride);
  await e2e.accept(stack, driver, booking.id);
  return { driver, passenger, ride, booking };
}

async function listen(user: User) {
  connectSocket(user.token);
  await new Promise<void>((resolve) => {
    const socket = getSocket();
    if (socket?.connected) resolve();
    else socket?.on("connect", () => resolve());
  });
  const heard: { bookingId: number; message: { id: number; senderId: number; body: string } }[] = [];
  getSocket()?.on("chat:message", (event: (typeof heard)[number]) => heard.push(event));
  return heard;
}

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});
afterEach(() => {
  disconnectSocket();
  setAuthToken(null);
});
afterAll(async () => {
  await stack?.stop();
});

describe("live: the chat (Phase 8)", () => {
  it("the passenger and the driver exchange messages and each hears the other's chat:message", async () => {
    const { driver, passenger, booking } = await accepted();
    const heardByDriver = await listen(driver);
    as(passenger);
    const sent = await sendMessage(booking.id, "  I am at the entrance  ");
    expect(sent).toMatchObject({ body: "I am at the entrance", mine: true });
    const end = Date.now() + 5000;
    while (heardByDriver.length === 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(heardByDriver[0]).toMatchObject({ bookingId: booking.id, message: { id: sent.id, senderId: passenger.id, body: "I am at the entrance" } });
    as(driver);
    await sendMessage(booking.id, "Coming");
    const history = await loadChat(booking.id);
    expect(history.chatOpen).toBe(true);
    expect(history.messages.map((item) => [item.body, item.mine])).toEqual([["I am at the entrance", false], ["Coming", true]]);
  });

  it("a stranger gets 404, an empty message 422, a message over 1000 characters MESSAGE_TOO_LONG (an emoji counts as one)", async () => {
    const { passenger, booking } = await accepted();
    const stranger = await e2e.registerUser(stack, "Stranger");
    as(stranger);
    expect((await refused(loadChat(booking.id))).status).toBe(404);
    expect((await refused(sendMessage(booking.id, "hello"))).status).toBe(404);
    as(passenger);
    expect((await refused(sendMessage(booking.id, "   "))).status).toBe(422);
    expect((await refused(sendMessage(booking.id, "x".repeat(1001)))).code).toBe("MESSAGE_TOO_LONG");
    await sendMessage(booking.id, "😀".repeat(1000));
  });

  it("after the passenger boards the chat is closed: sending is CHAT_CLOSED and the history stays readable", async () => {
    const { driver, passenger, ride, booking } = await accepted();
    as(passenger);
    await sendMessage(booking.id, "before boarding");
    await e2e.startRide(stack, driver, ride);
    await e2e.boardPassenger(stack, driver, booking.id);
    expect((await refused(sendMessage(booking.id, "too late"))).code).toBe("CHAT_CLOSED");
    const history = await loadChat(booking.id);
    expect(history.chatOpen).toBe(false);
    expect(history.messages.map((item) => item.body)).toEqual(["before boarding"]);
    as(driver);
    expect((await refused(sendMessage(booking.id, "also late"))).code).toBe("CHAT_CLOSED");
  });
});
