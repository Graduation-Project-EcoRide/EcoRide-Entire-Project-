/**
 * Live, integration Phase 10: after the trip (src/api/payments.ts and the histories) against the real backend with its fake clock:
 * a wallet fare paid at the drop-off, cash confirmed by both, a cash report that becomes a dispute, both ratings, the histories, and
 * an unpaid fare that defaults after 24 hours.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { ApiError, setAuthToken } from "../src/api/client";
import { bookingHistory, getBooking } from "../src/api/bookings";
import { confirmCash, pendingRatings, rateBooking, reportUnpaid } from "../src/api/payments";
import { endRide } from "../src/api/trips";
import { rideHistory } from "../src/api/rides";

type Stack = { baseUrl: string; clock: { now: () => Date; advance: (ms: number) => void }; runJob: (name: string) => Promise<unknown>; stop: () => Promise<void> };
type User = { id: number; token: string };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  registerUser: (stack: Stack, name: string) => Promise<User>;
  becomeDriver: (stack: Stack, user: User) => Promise<User>;
  topUp: (stack: Stack, user: User, amount: string) => Promise<number>;
  tripToDropOff: (stack: Stack, driver: User, passenger: User, options?: object) => Promise<{ ride: { id: number }; booking: { id: number }; drop: { fare: string; paid: boolean } }>;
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

async function people() {
  const driver = await e2e.becomeDriver(stack, await e2e.registerUser(stack, "Pay Driver"));
  await e2e.topUp(stack, driver, "20.00");
  const passenger = await e2e.registerUser(stack, "Pay Passenger");
  await e2e.topUp(stack, passenger, "10.00");
  return { driver, passenger };
}

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
});
afterEach(() => setAuthToken(null));
afterAll(async () => {
  await stack?.stop();
});

describe("live: after the trip (Phase 10)", () => {
  it("a wallet fare is paid at the drop-off; both rate once; the histories list the trip", async () => {
    const { driver, passenger } = await people();
    const { ride, booking, drop } = await e2e.tripToDropOff(stack, driver, passenger);
    expect(drop.paid).toBe(true);
    as(driver);
    await endRide(ride.id);
    as(passenger);
    expect((await pendingRatings()).map((item) => item.bookingId)).toContain(booking.id);
    await rateBooking(booking.id, 5, "  Great ride  ");
    expect((await refused(rateBooking(booking.id, 4, ""))).code).toBe("RATING_NOT_ALLOWED");
    as(driver);
    await rateBooking(booking.id, 4, "");
    as(passenger);
    const mine = await bookingHistory(1);
    const item = mine.items.find((entry) => entry.id === booking.id);
    expect(item).toMatchObject({ status: "completed", paymentStatus: "paid", rating: { given: 5, received: 4 } });
    as(driver);
    const rides = await rideHistory(1);
    expect(rides.items.find((entry) => entry.id === ride.id)).toMatchObject({ status: "completed", completedBookings: 1 });
  });

  it("cash: the passenger and the driver confirm, then it is paid; a report before the passenger confirmed is refused", async () => {
    const { driver, passenger } = await people();
    const { ride, booking } = await e2e.tripToDropOff(stack, driver, passenger, { paymentMethod: "cash" });
    as(driver);
    await endRide(ride.id);
    expect((await refused(reportUnpaid(booking.id))).code).toBe("PASSENGER_NOT_CONFIRMED");
    as(passenger);
    await confirmCash(booking.id);
    expect((await refused(confirmCash(booking.id))).code).toBe("CASH_CONFIRM_NOT_ALLOWED");
    as(driver);
    await confirmCash(booking.id);
    as(passenger);
    expect((await getBooking(booking.id)).paymentStatus).toBe("paid");
  });

  it("cash: the driver reports it unpaid after the passenger confirmed: disputed", async () => {
    const { driver, passenger } = await people();
    const { ride, booking } = await e2e.tripToDropOff(stack, driver, passenger, { paymentMethod: "cash" });
    as(driver);
    await endRide(ride.id);
    as(passenger);
    await confirmCash(booking.id);
    as(driver);
    await reportUnpaid(booking.id);
    as(passenger);
    expect((await getBooking(booking.id)).paymentStatus).toBe("disputed");
  });

  it("a cash fare nobody confirmed defaults 24 hours after the trip", async () => {
    const { driver, passenger } = await people();
    const { ride, booking } = await e2e.tripToDropOff(stack, driver, passenger, { paymentMethod: "cash" });
    as(driver);
    await endRide(ride.id);
    stack.clock.advance(25 * 3600 * 1000);
    await stack.runJob("defaultUnpaid");
    as(passenger);
    expect((await getBooking(booking.id)).paymentStatus).toBe("defaulted");
  });
});
