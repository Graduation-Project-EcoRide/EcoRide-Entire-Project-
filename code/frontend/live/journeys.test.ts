/**
 * Live, integration Phase 12: the main journeys end to end, every step through the app's own calls (src/api) against the real backend
 * with its fake clock. Only the admin decisions (Finance, Verification, Support) and the clock are played by the test. Each journey
 * ends with the database's consistency checks.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import * as auth from "../src/api/auth";
import { ApiError, setAuthToken } from "../src/api/client";
import { bookingCancellationPreview, cancelBooking, getBooking, requestBooking, searchRides } from "../src/api/bookings";
import { applyAsDriver } from "../src/api/driver";
import { deleteAccount, requestDeletionCode, setMode } from "../src/api/me";
import { confirmCash, payBooking, rateBooking, reportUnpaid } from "../src/api/payments";
import { acceptBooking, listRideRequests } from "../src/api/requests";
import { cancelRide, cancellationPreview, createRide } from "../src/api/rides";
import { createTicket, getTicket, sendSos } from "../src/api/support";
import { dropOff, endRide, markArrived, markNoShow, markOnBoard, startRide } from "../src/api/trips";
import { getWallet, requestTopup } from "../src/api/wallet";

type Stack = {
  baseUrl: string;
  otp: { lastCode: (phone: string) => string | null };
  clock: { now: () => Date; set: (date: Date) => void; advance: (ms: number) => void };
  post: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: unknown } }>;
  put: (token: string | null, path: string, body?: unknown) => Promise<{ status: number; body: { data: unknown } }>;
  runJob: (name: string) => Promise<unknown>;
  stop: () => Promise<void>;
};
type Place = { address: string; lng: number; lat: number };
const e2e = require("../../backend/tests/helpers/e2e") as {
  startStack: () => Promise<Stack>;
  adminLogin: (stack: Stack, username: string) => Promise<string>;
  expectChecksClean: (stack: Stack) => Promise<void>;
  PNG: Buffer;
  PDF: Buffer;
  JPEG: Buffer;
  A: Place;
  B: Place;
  NEAR_A: Place;
  NEAR_B: Place;
  HOUR: number;
  MIN: number;
};
const { ammanToday } = require("../../backend/src/lib/time") as { ammanToday: (date: Date) => string };

type Person = { id: number; token: string; mobile: string; phone: string; password: string };

let stack: Stack;
let folder: string;
let people = 0;
let references = 0;
let plates = 0;

const as = (person: Person) => setAuthToken(person.token);
const file = (name: string, bytes: Buffer) => {
  const target = path.join(folder, name);
  fs.writeFileSync(target, bytes);
  return pathToFileURL(target).href;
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

/** Sign up with the code the backend "sent", then log in again as the app does after a restart. */
async function signUp(name: string): Promise<Person> {
  const mobile = `07914${String(100000 + ++people).slice(1)}`;
  const password = "Passw0rd1";
  await auth.register(name, mobile, password);
  const phone = `+962${mobile.slice(1)}`;
  const code = stack.otp.lastCode(phone);
  if (!code) throw new Error("no code was sent");
  await auth.verifyRegistration(mobile, code);
  const session = await auth.login(mobile, password);
  return { id: session.user.id, token: session.token, mobile, phone, password };
}

/** A CliQ top-up with its proof, approved by Finance. */
async function topUp(person: Person, amount: string) {
  as(person);
  const row = await requestTopup({
    amount,
    cliqReference: `JRN-${++references}`,
    transferAt: new Date(stack.clock.now().getTime() - e2e.HOUR),
    proofUri: file(`proof-${references}.png`, e2e.PNG),
  });
  expect(row).toMatchObject({ type: "topup", status: "pending" });
  const finance = await e2e.adminLogin(stack, "finance");
  expect((await stack.post(finance, `/admin/finance/topups/${row.id}/approve`, {})).status).toBe(200);
}

/** Apply with the three documents, Verification approves, switch to driving. */
async function becomeDriver(person: Person) {
  as(person);
  await applyAsDriver({
    vehicle: { plateNumber: `JRN-${++plates}`, vehicleModel: "Kia EV6", vehicleColor: "Green", vehicleType: "electric", seatCapacity: 4 },
    drivingLicence: { uri: file(`driving-${plates}.png`, e2e.PNG) },
    drivingLicenceExpiry: "2031-05-01",
    vehicleLicence: { uri: file(`vehicle-${plates}.pdf`, e2e.PDF) },
    vehicleLicenceExpiry: "2031-06-01",
    insurance: { uri: file(`insurance-${plates}.jpg`, e2e.JPEG) },
  });
  const verification = await e2e.adminLogin(stack, "verification");
  expect((await stack.post(verification, `/admin/verification/items/${person.id}/approve`, {})).status).toBe(200);
  expect((await setMode("driver")).lastMode).toBe("driver");
}

async function driverAndPassenger(label: string) {
  const driver = await signUp(`${label} Driver`);
  await topUp(driver, "20.00");
  await becomeDriver(driver);
  const passenger = await signUp(`${label} Passenger`);
  await topUp(passenger, "10.00");
  return { driver, passenger };
}

/** The driver offers a ride 3 hours ahead; the passenger finds it and asks for a seat; the driver accepts it from the requests. */
async function bookedRide(driver: Person, passenger: Person, paymentMethod: "wallet" | "cash" = "wallet", departIn = 3 * e2e.HOUR) {
  as(driver);
  const ride = await createRide({ start: e2e.A, end: e2e.B, stops: [], departureAt: new Date(stack.clock.now().getTime() + departIn), seats: 3 });
  as(passenger);
  const found = await searchRides({ pickup: e2e.NEAR_A, dropoff: e2e.NEAR_B, date: ammanToday(new Date(ride.departureAt)) });
  expect(found.rides.map((item) => item.rideId)).toContain(ride.id);
  const booking = await requestBooking({ rideId: ride.id, pickup: e2e.NEAR_A, dropoff: e2e.NEAR_B, paymentMethod });
  as(driver);
  expect((await listRideRequests(ride.id)).map((item) => item.id)).toContain(booking.id);
  await acceptBooking(booking.id);
  return { ride, booking };
}

/** Moves the clock into the start window and starts the ride; the driver reaches the pick-up. */
async function startAndArrive(driver: Person, ride: { id: number; departureAt: string }, bookingId: number) {
  stack.clock.set(new Date(new Date(ride.departureAt).getTime() - 5 * e2e.MIN));
  as(driver);
  await startRide(ride.id, true);
  await markArrived(bookingId, e2e.NEAR_A);
}

beforeAll(async () => {
  stack = await e2e.startStack();
  process.env.EXPO_PUBLIC_API_BASE_URL = stack.baseUrl;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "ecoride-journeys-"));
});
afterEach(async () => {
  setAuthToken(null);
  await e2e.expectChecksClean(stack);
});
afterAll(async () => {
  await stack?.stop();
  if (folder) fs.rmSync(folder, { recursive: true, force: true });
});

describe("live: the main journeys (Phase 12)", () => {
  it("passenger onboarding: sign up, log in, top up with a proof, the balance arrives", async () => {
    const passenger = await signUp("Journey Passenger");
    await topUp(passenger, "7.50");
    as(passenger);
    expect(await getWallet()).toMatchObject({ balance: "7.50", available: "7.50" });
  });

  it("driver onboarding and a wallet trip with an SOS on the way: paid at the drop-off, rated by both", async () => {
    const { driver, passenger } = await driverAndPassenger("Wallet");
    const { ride, booking } = await bookedRide(driver, passenger);
    await startAndArrive(driver, ride, booking.id);
    await markOnBoard(booking.id);
    as(passenger);
    const sos = await sendSos({ bookingId: booking.id, lng: e2e.NEAR_A.lng, lat: e2e.NEAR_A.lat, occurredAt: stack.clock.now().toISOString() });
    expect(await getTicket(sos.ticketId)).toMatchObject({ category: "sos", priority: "high" });
    as(driver);
    expect(await dropOff(booking.id)).toMatchObject({ paid: true });
    await endRide(ride.id);
    as(passenger);
    expect((await getBooking(booking.id)).paymentStatus).toBe("paid");
    await rateBooking(booking.id, 5, "Smooth trip");
    as(driver);
    await rateBooking(booking.id, 5, "");
  });

  it("cash dispute: the passenger says paid, the driver reports not paid, the passenger opens a dispute ticket", async () => {
    const { driver, passenger } = await driverAndPassenger("Cash");
    const { ride, booking } = await bookedRide(driver, passenger, "cash");
    await startAndArrive(driver, ride, booking.id);
    await markOnBoard(booking.id);
    await dropOff(booking.id);
    await endRide(ride.id);
    as(passenger);
    await confirmCash(booking.id);
    as(driver);
    await reportUnpaid(booking.id);
    as(passenger);
    expect((await getBooking(booking.id)).paymentStatus).toBe("disputed");
    const ticket = await createTicket({ category: "cash_dispute", description: "I paid the driver in cash", bookingId: booking.id });
    expect(ticket.id).toBeGreaterThan(0);
  });

  it("cancellations: the passenger cancels a booking with its preview; the driver cancels a ride and the passenger is told", async () => {
    const { driver, passenger } = await driverAndPassenger("Cancel");
    const first = await bookedRide(driver, passenger);
    as(passenger);
    const preview = await bookingCancellationPreview(first.booking.id);
    expect(preview).toBeTruthy();
    await cancelBooking(first.booking.id);
    expect((await getBooking(first.booking.id)).status).toMatch(/^cancelled/);
    const second = await bookedRide(driver, passenger, "wallet", 8 * e2e.HOUR); // not overlapping the first ride
    as(driver);
    expect(await cancellationPreview(second.ride.id)).toBeTruthy();
    await cancelRide(second.ride.id, "VEHICLE_PROBLEM");
    as(passenger);
    expect((await getBooking(second.booking.id)).status).toMatch(/^cancelled/);
  });

  it("no-show dispute: marked after 10 minutes, disputed by the passenger, reversed by Support (the deposit comes back)", async () => {
    const { driver, passenger } = await driverAndPassenger("NoShow");
    const { ride, booking } = await bookedRide(driver, passenger);
    await startAndArrive(driver, ride, booking.id);
    expect((await refused(markNoShow(booking.id))).code).toBe("NO_SHOW_TOO_EARLY");
    stack.clock.advance(11 * e2e.MIN);
    await markNoShow(booking.id);
    as(passenger);
    expect((await getBooking(booking.id)).status).toBe("no_show");
    expect((await getWallet()).balance).toBe("9.00"); // the deposit went to the driver
    await createTicket({ category: "no_show_dispute", description: "I was at the pick-up point", bookingId: booking.id });
    const support = await e2e.adminLogin(stack, "support");
    expect((await stack.post(support, `/admin/support/bookings/${booking.id}/reverse-no-show`, { reason: "The passenger was there" })).status).toBe(201);
    expect((await getWallet()).balance).toBe("10.00"); // the deposit is back
    as(driver);
    await endRide(ride.id);
  });

  it("default recovery: a wallet fare the wallet cannot pay defaults after 24 hours, and the next top-up recovers the debt", async () => {
    const driver = await signUp("Default Driver");
    await topUp(driver, "20.00");
    await becomeDriver(driver);
    const passenger = await signUp("Default Passenger");
    await topUp(passenger, "1.00"); // exactly the deposit
    // the Super Admin raises the rate so this short trip costs more than the wallet holds (each ride keeps its own copy of the rate)
    const superAdmin = await e2e.adminLogin(stack, "super");
    const setRate = (value: string) => stack.put(superAdmin, "/admin/settings/rate_per_km_electric", { value, reason: "Journey test of a high fare" });
    expect((await setRate("0.600")).status).toBe(200);
    const { ride, booking } = await bookedRide(driver, passenger);
    expect((await setRate("0.040")).status).toBe(200);
    await startAndArrive(driver, ride, booking.id);
    await markOnBoard(booking.id);
    expect(await dropOff(booking.id)).toMatchObject({ paid: false });
    await endRide(ride.id);
    as(passenger);
    expect((await refused(payBooking(booking.id))).code).toBe("INSUFFICIENT_BALANCE");
    stack.clock.advance(25 * e2e.HOUR);
    await stack.runJob("defaultUnpaid");
    expect((await getBooking(booking.id)).paymentStatus).toBe("defaulted");
    const owing = await getWallet();
    expect(Number(owing.balance)).toBeLessThan(0);
    expect(owing.canRequestRides).toBe(false);
    await topUp(passenger, "20.00"); // the debt is recovered first
    as(passenger);
    const after = await getWallet();
    expect(Number(after.balance)).toBeCloseTo(20 + Number(owing.balance), 2);
    expect(after.canRequestRides).toBe(true);
  });

  it("account deletion: a user with an empty wallet deletes the account with a code; logging in is refused", async () => {
    const person = await signUp("Leaving User");
    stack.clock.advance(61_000); // one code per phone per minute
    as(person);
    await requestDeletionCode(person.password);
    const code = stack.otp.lastCode(person.phone);
    if (!code) throw new Error("no code was sent");
    await deleteAccount(code);
    setAuthToken(null);
    expect((await refused(auth.login(person.mobile, person.password))).code).toBe("INVALID_CREDENTIALS");
  });
});
