/**
 * Live, integration Phase 6: addresses, routes and the driver's rides (src/api/geo.ts, src/api/rides.ts) against the real
 * backend with its fake maps server (approved double F16; the real containers are checked on the device).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { addressAt, previewRoute, searchPlaces } from "../src/api/geo";
import { cancelRide, cancellationPreview, createRide, editRide, getDriverRide, listUpcomingRides } from "../src/api/rides";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = { baseUrl: string; clock: { now: () => Date }; stop: () => Promise<void> };
type User = { id: number; token: string };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  HOUR: number;
  DAY: number;
};

let stack: Stack;
const abdali = { address: "Abdali, Amman, Jordan", lng: 35.9066, lat: 31.964 };
const university = { address: "University of Jordan, Amman, Jordan", lng: 35.873, lat: 32.014 };
const shmeisani = { address: "Shmeisani, Amman", lng: 35.895, lat: 31.99 };
const ahead = (ms: number) => new Date(stack.clock.now().getTime() + ms);

async function driver(withBalance = true) {
  const user = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Rides Tester"));
  if (withBalance) await e2e.topUp(stack, user, "20.00");
  setAuthToken(user.token);
  return user;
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

describe("live: places, routes and the driver's rides (Phase 6)", () => {
  it("searches an address, reads the address at a point and previews a route", async () => {
    await driver();
    const found = await searchPlaces("Abdali", "en");
    expect(found[0]).toMatchObject({ lng: expect.any(Number), lat: expect.any(Number) });
    expect(found[0]?.address).toContain("Abdali");
    expect(await searchPlaces("nowhere-at-all", "en")).toEqual([]);
    expect(typeof (await addressAt({ lng: 35.9066, lat: 31.964 }, "en"))).toBe("string");
    const route = await previewRoute([abdali, shmeisani, university]);
    expect(route.coordinates.length).toBeGreaterThanOrEqual(3);
    expect(route.distanceKm).toBeGreaterThan(0);
    expect(route.durationMin).toBeGreaterThan(0);
  });

  it("a point outside Jordan is refused", async () => {
    await driver();
    expect((await refused(previewRoute([abdali, { lng: 31.2357, lat: 30.0444 }]))).status).toBe(422);
  });

  it("creates a ride with a stop, lists it, reads it with its route, and refuses a departure that is too soon", async () => {
    await driver();
    const ride = await createRide({ start: abdali, end: university, stops: [shmeisani], departureAt: ahead(3 * e2e.HOUR), seats: 3 });
    expect(ride).toMatchObject({ status: "available", seatsTotal: 3, seatsAvailable: 3 });
    expect(ride.stops).toHaveLength(1);
    expect((await listUpcomingRides()).map((item) => item.id)).toContain(ride.id);
    const read = await getDriverRide(ride.id);
    expect(read.route.length).toBeGreaterThan(2);
    expect(read.counts).toBeDefined();
    const soon = await refused(createRide({ start: abdali, end: university, stops: [], departureAt: ahead(30 * 60_000), seats: 2 }));
    expect(soon.code).toBe("DEPARTURE_OUT_OF_WINDOW");
  });

  it("a driver under the wallet minimum cannot offer a ride", async () => {
    await driver(false);
    const error = await refused(createRide({ start: abdali, end: university, stops: [], departureAt: ahead(3 * e2e.HOUR), seats: 2 }));
    expect(error.code).toBe("BALANCE_BELOW_DRIVER_MINIMUM");
  });

  it("edits the seats and the departure before any acceptance, and the stops (the route is calculated again)", async () => {
    await driver();
    const ride = await createRide({ start: abdali, end: university, stops: [], departureAt: ahead(3 * e2e.HOUR), seats: 3 });
    const changed = await editRide(ride.id, { seats: 2, departureAt: ahead(5 * e2e.HOUR) });
    expect(changed.seatsTotal).toBe(2);
    const withStop = await editRide(ride.id, { stops: [shmeisani] });
    expect(withStop.stops).toHaveLength(1);
  });

  it("cancels a ride: the cost is shown first (free 12 hours or more ahead), then the ride is cancelled", async () => {
    const user = await driver();
    const ride = await createRide({ start: abdali, end: university, stops: [], departureAt: ahead(2 * e2e.DAY), seats: 2 });
    expect(await cancellationPreview(ride.id)).toMatchObject({ late: false, affectedPassengers: 0 });
    // the driver's own screens hear ride:updated when the ride is cancelled
    connectSocket(user.token);
    await new Promise<void>((resolve) => {
      const socket = getSocket();
      if (socket?.connected) resolve();
      else socket?.on("connect", () => resolve());
    });
    const heard: unknown[] = [];
    getSocket()?.on("ride:updated", (payload: unknown) => heard.push(payload));
    const cancelled = await cancelRide(ride.id, "SCHEDULE_CHANGE");
    const end = Date.now() + 5000;
    while (heard.length === 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(heard[0]).toMatchObject({ rideId: ride.id, status: "cancelled" });
    expect(cancelled.ride.status).toBe("cancelled");
    expect((await listUpcomingRides()).map((item) => item.id)).not.toContain(ride.id);
  });
});
