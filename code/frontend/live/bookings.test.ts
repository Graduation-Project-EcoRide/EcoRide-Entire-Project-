/**
 * Live, integration Phase 7: the booking handshake (src/api/bookings.ts, src/api/requests.ts) against the real backend with its
 * fake clock and fake maps. A driver offers a ride, passengers find and request it, the driver answers.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { bookingCancellationPreview, cancelBooking, changePaymentMethod, getBooking, getPublicProfile, getPublicRide, listMyBookings, requestBooking, searchRides } from "../src/api/bookings";
import { acceptBooking, listRideBookings, listRideRequests, rejectBooking, removePassenger } from "../src/api/requests";
import { createRide } from "../src/api/rides";
import { getWallet } from "../src/api/wallet";
import { connectSocket, disconnectSocket, getSocket } from "../src/realtime/socket";

type Stack = { baseUrl: string; clock: { now: () => Date }; stop: () => Promise<void> };
type User = { id: number; token: string };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  A: { address: string; lng: number; lat: number };
  B: { address: string; lng: number; lat: number };
  NEAR_A: { address: string; lng: number; lat: number };
  NEAR_B: { address: string; lng: number; lat: number };
  HOUR: number;
  DAY: number;
};

let stack: Stack;
const ahead = (ms: number) => new Date(stack.clock.now().getTime() + ms);
const as = (user: User) => setAuthToken(user.token);
const date = (at: Date) => new Date(at.getTime() + 3 * 3600_000).toISOString().slice(0, 10); // the Jordan day (UTC+3)

async function driver() {
  const user = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Booking Driver"));
  await e2e.topUp(stack, user, "20.00");
  return user;
}
async function passenger(name = "Booking Passenger") {
  const user = await e2e.registerUser(stack, name);
  await e2e.topUp(stack, user, "10.00");
  return user;
}
async function offer(owner: User, seats = 3, departIn = 3 * e2e.HOUR) {
  as(owner);
  return createRide({ start: e2e.A, end: e2e.B, stops: [], departureAt: ahead(departIn), seats });
}
const request = (rideId: number, method: "wallet" | "cash" = "wallet") => requestBooking({ rideId, pickup: e2e.NEAR_A, dropoff: e2e.NEAR_B, paymentMethod: method });

async function refused(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("the request was not refused");
}

async function nextNotification(type: string, trigger: () => Promise<unknown>) {
  const heard: { type: string; params: Record<string, string> }[] = [];
  getSocket()?.on("notification", (event: { type: string; params: Record<string, string> }) => heard.push(event));
  await trigger();
  const end = Date.now() + 5000;
  while (!heard.some((event) => event.type === type) && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return heard.find((event) => event.type === type);
}

async function connected(user: User) {
  connectSocket(user.token);
  await new Promise<void>((resolve) => {
    const socket = getSocket();
    if (socket?.connected) resolve();
    else socket?.on("connect", () => resolve());
  });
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

describe("live: the booking handshake (Phase 7)", () => {
  it("a passenger finds the ride by searching and reads its public side", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const rider = await passenger();
    as(rider);
    const found = await searchRides({ pickup: e2e.NEAR_A, dropoff: e2e.NEAR_B, date: date(ahead(3 * e2e.HOUR)) });
    const item = found.rides.find((candidate) => candidate.rideId === ride.id);
    expect(item).toMatchObject({ seatsAvailable: 3, driver: { id: owner.id } });
    expect(item?.fareRange.min).toMatch(/^\d+\.\d{2}$/);
    expect((await getPublicRide(ride.id)).driver.id).toBe(owner.id);
    expect((await getPublicProfile(owner.id)).isDriver).toBe(true);
    // a day with nothing: the answer is empty
    const empty = await searchRides({ pickup: e2e.NEAR_A, dropoff: e2e.NEAR_B, date: date(ahead(5 * e2e.DAY)) });
    expect(empty.rides).toEqual([]);
  });

  it("a request is pending and holds 1.00 JOD; a second one on the same ride is refused; cancelling releases the hold", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const rider = await passenger();
    as(rider);
    const before = await getWallet();
    const pending = await request(ride.id);
    expect(pending).toMatchObject({ status: "pending", paymentMethod: "wallet" });
    expect((await getWallet()).held).toBe("1.00");
    expect(Number((await getWallet()).available)).toBe(Number(before.available) - 1);
    expect((await refused(request(ride.id))).code).toBe("ALREADY_REQUESTED");
    expect((await listMyBookings("active")).map((item) => item.id)).toContain(pending.id);
    expect(await bookingCancellationPreview(pending.id)).toMatchObject({ cancellable: true, free: true, rule: "pending" });
    await cancelBooking(pending.id);
    expect((await getWallet()).held).toBe("0.00");
    expect((await getBooking(pending.id)).status).toBe("cancelled");
  });

  it("the payment method changes until the fare is paid", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const rider = await passenger();
    as(rider);
    const pending = await request(ride.id);
    expect((await changePaymentMethod(pending.id, "cash")).paymentMethod).toBe("cash");
  });

  it("the driver sees the requests oldest first and accepts the first one: the passenger hears BOOKING_ACCEPTED and sees the plate", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const first = await passenger("First Rider");
    const second = await passenger("Second Rider");
    as(first);
    const firstBooking = await request(ride.id);
    as(second);
    const secondBooking = await request(ride.id);
    as(owner);
    const waiting = await listRideRequests(ride.id);
    expect(waiting.map((item) => item.id)).toEqual([firstBooking.id, secondBooking.id]);
    expect(waiting[0]?.passenger?.fullName).toBe("First Rider");
    await connected(first);
    as(owner);
    const heard = await nextNotification("BOOKING_ACCEPTED", () => acceptBooking(firstBooking.id));
    expect(Number(heard?.params.bookingId)).toBe(firstBooking.id);
    as(first);
    const accepted = await getBooking(firstBooking.id);
    expect(accepted).toMatchObject({ status: "accepted", chatOpen: true });
    expect(accepted.ride.vehicle?.plateNumber).toBeTruthy();
    as(owner);
    expect((await listRideBookings(ride.id, "accepted")).map((item) => item.id)).toEqual([firstBooking.id]);
  });

  it("the last seat: accepting it rejects the other request with RIDE_FULL", async () => {
    const owner = await driver();
    const ride = await offer(owner, 1);
    const first = await passenger("First Rider");
    const second = await passenger("Second Rider");
    as(first);
    const firstBooking = await request(ride.id);
    as(second);
    const secondBooking = await request(ride.id);
    as(owner);
    const answer = await acceptBooking(firstBooking.id);
    expect(answer.rideFull).toBe(true);
    expect(answer.autoRejectedIds).toEqual([secondBooking.id]);
    as(second);
    expect(await getBooking(secondBooking.id)).toMatchObject({ status: "rejected", reasonCode: "RIDE_FULL" });
  });

  it("the driver can reject with a reason code", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const rider = await passenger();
    as(rider);
    const pending = await request(ride.id);
    as(owner);
    await rejectBooking(pending.id, "PICKUP_TOO_FAR");
    as(rider);
    expect(await getBooking(pending.id)).toMatchObject({ status: "rejected", reasonCode: "PICKUP_TOO_FAR" });
  });

  it("removing a passenger within 10 minutes of the acceptance is free", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const rider = await passenger();
    as(rider);
    const pending = await request(ride.id);
    as(owner);
    await acceptBooking(pending.id);
    const removed = await removePassenger(pending.id, "EMERGENCY");
    expect(removed).toMatchObject({ late: false, compensation: "0.00" });
    as(rider);
    expect((await getBooking(pending.id)).status).toBe("cancelled");
    expect((await getWallet()).held).toBe("0.00");
  });

  it("a request without the deposit is refused INSUFFICIENT_BALANCE", async () => {
    const owner = await driver();
    const ride = await offer(owner);
    const broke = await e2e.registerUser(stack, "No Money");
    as(broke);
    expect((await refused(request(ride.id))).code).toBe("INSUFFICIENT_BALANCE");
  });
});
