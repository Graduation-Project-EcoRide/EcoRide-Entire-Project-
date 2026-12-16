/**
 * Live, integration Phase 9: the trip (src/api/trips.ts, the socket's ride rooms and location updates) against the real backend with
 * its fake clock: the start window, the driver's fixes reaching the passenger, arrived, on board, drop-off and the end.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { getBooking } from "../src/api/bookings";
import { dropOff, endRide, lastLocation, markArrived, markOnBoard, startRide } from "../src/api/trips";
import { connectSocket, disconnectSocket, getSocket, joinRide, sendLocation } from "../src/realtime/socket";

type Point = { address: string; lng: number; lat: number };
type Stack = { baseUrl: string; clock: { now: () => Date; set: (d: Date) => void; advance: (ms: number) => void }; stop: () => Promise<void> };
type User = { id: number; token: string };
type Ride = { id: number; departureAt: string };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  createRide: (stack: Stack, driver: User, options?: object) => Promise<Ride>;
  findAndRequest: (stack: Stack, passenger: User, ride: Ride) => Promise<{ id: number }>;
  accept: (stack: Stack, driver: User, bookingId: number) => Promise<unknown>;
  A: Point;
  B: Point;
  NEAR_A: Point;
  NEAR_B: Point;
};

let stack: Stack;
const as = (user: User) => setAuthToken(user.token);
const MIN = 60_000;

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

async function connected(token: string) {
  connectSocket(token);
  await new Promise<void>((resolve) => {
    const socket = getSocket();
    if (socket?.connected) resolve();
    else socket?.on("connect", () => resolve());
  });
}

/** A driver with one accepted passenger on a ride 3 hours ahead. */
async function acceptedTrip() {
  const driver = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Trip Driver"));
  await e2e.topUp(stack, driver, "20.00");
  const passenger = await e2e.registerUser(stack, "Trip Passenger");
  await e2e.topUp(stack, passenger, "10.00");
  const ride = await e2e.createRide(stack, driver, { departIn: 3 * 60 * MIN });
  const booking = await e2e.findAndRequest(stack, passenger, ride);
  await e2e.accept(stack, driver, booking.id);
  return { driver, passenger, ride, booking };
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

describe("live: the trip (Phase 9)", () => {
  it("the start is refused before the window and without the background permission", async () => {
    const { driver, ride } = await acceptedTrip();
    as(driver);
    expect((await refused(startRide(ride.id, true))).code).toBe("START_WINDOW_CLOSED");
    stack.clock.set(new Date(new Date(ride.departureAt).getTime() - 5 * MIN));
    expect((await refused(startRide(ride.id, false))).code).toBe("LOCATION_PERMISSION_REQUIRED");
  });

  it("start, fixes reach the passenger's room, arrived within 150 m, on board, drop-off with the fare, end with the commission", async () => {
    const { driver, passenger, ride, booking } = await acceptedTrip();
    stack.clock.set(new Date(new Date(ride.departureAt).getTime() - 5 * MIN));
    as(driver);
    expect((await startRide(ride.id, true)).status).toBe("in_progress");

    // the passenger watches the ride
    await connected(passenger.token);
    expect(await joinRide(ride.id)).toEqual({ ok: true });
    const seen: { rideId: number; lng: number; lat: number }[] = [];
    getSocket()?.on("ride:location", (event: { rideId: number; lng: number; lat: number }) => seen.push(event));
    const passengerSocket = getSocket();

    // the driver's phone sends fixes from the start towards the pick-up and on to the drop-off
    const { io } = require("socket.io-client") as typeof import("socket.io-client");
    const driverSocket = io(stack.baseUrl, { auth: { token: driver.token }, transports: ["websocket"], forceNew: true });
    await new Promise<void>((resolve) => driverSocket.on("connect", () => resolve()));
    const send = (lng: number, lat: number) =>
      new Promise<{ ok: boolean; km?: number; ignored?: string }>((resolve) => driverSocket.emit("location:update", { rideId: ride.id, lng, lat, accuracy: 8 }, resolve));
    const path = [[e2e.A.lng, e2e.A.lat], [e2e.NEAR_A.lng, e2e.NEAR_A.lat], [35.9, 31.95], [e2e.NEAR_B.lng, e2e.NEAR_B.lat]];
    const first = path[0] as [number, number];
    expect((await send(first[0], first[1])).ok).toBe(true);
    const end = Date.now() + 5000;
    while (seen.length === 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen[0]).toMatchObject({ rideId: ride.id, lng: first[0], lat: first[1] });
    expect(passengerSocket).toBe(getSocket());
    // a fix less than 4 seconds later is ignored quietly
    expect(await send(first[0] + 0.001, first[1])).toEqual({ ok: true, ignored: "THROTTLED" });

    stack.clock.advance(60_000);
    const atPickup = path[1] as [number, number];
    const second = await send(atPickup[0], atPickup[1]);
    expect(second.ok).toBe(true);
    expect(second.km).toBeGreaterThan(0);
    as(passenger);
    expect(await lastLocation(ride.id)).toMatchObject({ lng: atPickup[0], lat: atPickup[1] });

    as(driver);
    expect((await refused(markArrived(booking.id, { lng: 35.95, lat: 31.95 }))).code).toBe("TOO_FAR_FROM_PICKUP");
    await markArrived(booking.id, { lng: atPickup[0], lat: atPickup[1] });
    await markOnBoard(booking.id);
    for (const point of path.slice(2) as [number, number][]) {
      stack.clock.advance(120_000);
      await send(point[0], point[1]);
    }
    const dropped = await dropOff(booking.id);
    expect(dropped.fare).toMatch(/^\d+\.\d{2}$/);
    expect(dropped.paid).toBe(true);
    const summary = await endRide(ride.id);
    expect(summary.ride.status).toBe("completed");
    expect(summary.commission).toMatch(/^\d+\.\d{2}$/);
    as(passenger);
    expect((await getBooking(booking.id)).status).toBe("completed");
    driverSocket.close();
  });
});
