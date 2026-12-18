/**
 * Canned backend answers for the smoke tests. Typed from the backend's OpenAPI file, and this file is part of
 * `npm run typecheck` (tsconfig.json "include"), so a canned answer of the wrong shape fails the typecheck.
 * Pure data: no Jest and no React here.
 */
import type { components } from "../src/api/generated/schema";

type User = components["schemas"]["User"];
type AuthSession = components["schemas"]["AuthSessionResponse"]["data"];
type WalletSummary = components["schemas"]["WalletSummary"];
type WalletTransaction = components["schemas"]["WalletTransaction"];

/** An approved driver profile (the user can switch to driver mode). */
export function approvedDriver(): NonNullable<User["driver"]> {
  return {
    status: "approved",
    vehicle: { plateNumber: "12-34567", model: "Hyundai Ioniq", color: "White", type: "electric", seatCapacity: 4 },
    reverificationDate: "2033-12-31",
    pendingVehicleChange: false,
  };
}

/** The default signed-in user: a passenger with 12.50 JOD. */
export function user(overrides: Partial<User> = {}): User {
  return {
    id: 1,
    fullName: "Maya Al-Salem",
    phone: "+962790000000",
    photoUrl: null,
    status: "active",
    lastMode: "passenger",
    // an approved driver, so the role switch is there; a test of a plain passenger passes `driver: null`
    driver: approvedDriver(),
    wallet: { balance: "12.50", held: "0.00", available: "12.50" },
    rating: { asDriver: { average: null, count: 0 }, asPassenger: { average: 4.8, count: 12 } },
    createdAt: "2026-09-01T08:00:00.000Z",
    ...overrides,
  };
}

/** The default wallet: 12.50 JOD, nothing held (matches `user()`), an approved driver. */
export function wallet(overrides: Partial<WalletSummary> = {}): WalletSummary {
  return {
    balance: "12.50",
    held: "0.00",
    available: "12.50",
    withdrawable: "11.50",
    driverMinBalance: "5.00",
    isApprovedDriver: true,
    canOfferRides: true,
    canRequestRides: true,
    ...overrides,
  };
}

/** One ledger row. */
export function transaction(overrides: Partial<WalletTransaction> = {}): WalletTransaction {
  return {
    id: 1,
    type: "topup",
    amount: "20.00",
    status: "completed",
    rideId: null,
    bookingId: null,
    cliqReference: "CQ-100001",
    note: null,
    createdAt: "2026-12-11T12:00:00.000Z",
    ...overrides,
  };
}

/** A login or registration answer for `user`. */
export function session(overrides: Partial<User> = {}): AuthSession {
  return { token: "test-token", expiresAt: "2027-01-11T08:00:00.000Z", user: user(overrides) };
}

/** An error body as the backend sends it. */
export function apiError(code: components["schemas"]["ErrorCode"], details: unknown = null) {
  return { error: { code, message: code, details } };
}

type DriverProfile = components["schemas"]["DriverProfile"];
type DriverDocument = components["schemas"]["DriverDocument"];

/** One submitted document. */
export function driverDocument(overrides: Partial<DriverDocument> = {}): DriverDocument {
  return { id: 1, type: "driving_licence", status: "approved", expiryDate: "2033-12-31", rejectReason: null, submittedAt: "2026-09-02T08:00:00.000Z", ...overrides };
}

/** The default driver profile: approved, one registered vehicle, three approved documents (matches `approvedDriver()`). */
export function driverProfile(overrides: Partial<DriverProfile> = {}): DriverProfile {
  return {
    status: "approved",
    vehicle: { plateNumber: "12-34567", model: "Hyundai Ioniq", color: "White", type: "electric", seatCapacity: 4 },
    pendingVehicle: null,
    reverificationDate: "2033-12-31",
    pendingItem: null,
    documents: [
      driverDocument({ id: 1, type: "driving_licence" }),
      driverDocument({ id: 2, type: "vehicle_licence" }),
      driverDocument({ id: 3, type: "insurance", expiryDate: null }),
    ],
    ...overrides,
  };
}

/** The public settings (GET /settings/public). */
export function publicSettings() {
  return { depositJod: "1.00", driverMinBalance: "5.00", matchRadiusKm: 1, ratesPerKm: { electric: "0.025", hybrid: "0.050" }, commissionPerRide: "0.10" };
}

type Place = components["schemas"]["Place"];
export type PlaceT = Place;
type DriverRide = components["schemas"]["DriverRide"];

/** Places the fake address search knows, with the name in each language (the backend answers in the language asked). */
export const PLACES = [
  { en: "Abdali, Amman, Jordan", ar: "العبدلي، عمّان، الأردن", lng: 35.9066, lat: 31.964 },
  { en: "Shmeisani, Amman, Jordan", ar: "الشميساني، عمّان، الأردن", lng: 35.895, lat: 31.99 },
  { en: "University of Jordan, Amman", ar: "الجامعة الأردنية، عمّان", lng: 35.873, lat: 32.014 },
  { en: "Sweileh, Amman, Jordan", ar: "صويلح، عمّان، الأردن", lng: 35.84, lat: 32.02 },
] as const;

export function place(name: "Abdali" | "Shmeisani" | "University" | "Sweileh", language: "en" | "ar" = "en"): Place {
  const found = PLACES[["Abdali", "Shmeisani", "University", "Sweileh"].indexOf(name)];
  if (!found) throw new Error(name);
  return { address: found[language], lng: found.lng, lat: found.lat };
}

/** A ride of the signed-in driver, available, leaving 2 days after the fake clock (12 Dec 2026, 10:00 Jordan). */
export function driverRide(overrides: Partial<DriverRide> = {}): DriverRide {
  return {
    id: 7,
    status: "available",
    start: place("Abdali"),
    end: place("University"),
    stops: [],
    route: [[35.9066, 31.964], [35.873, 32.014]],
    distanceKm: 8.44,
    departureAt: "2026-12-14T07:30:00.000Z",
    estDurationMin: 12,
    estArrivalAt: "2026-12-14T07:42:00.000Z",
    ratePerKm: "0.040",
    vehicleType: "electric",
    seatsTotal: 3,
    seatsAvailable: 3,
    startedAt: null,
    endedAt: null,
    actualKm: null,
    counts: { pending: 0, accepted: 0, onBoard: 0 },
    cancelledBy: null,
    cancelReason: null,
    ...overrides,
  };
}

/** The same ride as `GET /rides/mine` lists it. */
export function rideSummary(ride: DriverRide) {
  return {
    id: ride.id,
    status: ride.status,
    startAddress: ride.start.address,
    endAddress: ride.end.address,
    stops: ride.stops,
    departureAt: ride.departureAt,
    estDurationMin: ride.estDurationMin,
    estArrivalAt: ride.estArrivalAt,
    ratePerKm: ride.ratePerKm,
    vehicleType: ride.vehicleType,
    seatsTotal: ride.seatsTotal,
    seatsAvailable: ride.seatsAvailable,
  };
}

type Booking = components["schemas"]["Booking"];
type SearchItem = components["schemas"]["SearchItem"];
type PublicRide = components["schemas"]["PublicRide"];
type PublicProfile = components["schemas"]["PublicProfile"];

/** The driver of the fixtures' rides, as the search and a booking show them. */
export const DRIVER = { id: 21, fullName: "Layla Haddad", photoUrl: null, rating: { average: 4.5, count: 3 } };

/** One ride of the search answer: Abdali to the University, 2 days after the fake clock, 3 seats left, 0.34 JOD. */
export function searchItem(overrides: Partial<SearchItem> = {}): SearchItem {
  return {
    rideId: 7,
    departureAt: "2026-12-14T07:30:00.000Z",
    estArrivalAt: "2026-12-14T07:42:00.000Z",
    seatsAvailable: 3,
    startAddress: "Abdali, Amman",
    endAddress: "University of Jordan, Amman",
    driver: DRIVER,
    vehicle: { model: "Nissan Leaf", color: "White", type: "electric" },
    pickupDistanceM: 12,
    dropoffDistanceM: 20,
    segmentKm: 8.4,
    fareRange: { min: "0.34", max: "0.34" },
    matchType: "exact",
    meetPickup: { lng: 35.9066, lat: 31.964 },
    meetDropoff: { lng: 35.873, lat: 32.014 },
    ...overrides,
  };
}

/** The same ride as a passenger reads it (`GET /rides/{id}`). */
export function publicRide(overrides: Partial<PublicRide> = {}): PublicRide {
  const ride = driverRide();
  return { id: ride.id, status: "available", start: ride.start, end: ride.end, stops: [], route: ride.route, distanceKm: 8.44, departureAt: ride.departureAt, estDurationMin: 12, estArrivalAt: ride.estArrivalAt, ratePerKm: "0.040", vehicleType: "electric", seatsTotal: 3, seatsAvailable: 3, startedAt: null, endedAt: null, driver: DRIVER, vehicle: { model: "Nissan Leaf", color: "White", type: "electric" }, ...overrides };
}

export function publicProfile(overrides: Partial<PublicProfile> = {}): PublicProfile {
  return {
    id: DRIVER.id,
    fullName: DRIVER.fullName,
    photoUrl: null,
    rating: { asDriver: { average: 4.5, count: 3 }, asPassenger: { average: null, count: 0 } },
    reviews: [{ rating: 5, review: "Great ride, very clean car", role: "driver", at: "2026-10-12T08:20:00.000Z" }],
    isDriver: true,
    vehicle: { model: "Nissan Leaf", color: "White", type: "electric" },
    ...overrides,
  };
}

/** A pending booking of the signed-in passenger on the search item's ride (expires 12 hours after the request). */
export function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 31,
    rideId: 7,
    status: "pending",
    paymentMethod: "wallet",
    pickup: place("Abdali"),
    dropoff: place("University"),
    plannedKm: 8.4,
    fareRange: { min: "0.34", max: "0.34" },
    fare: null,
    paymentStatus: "unpaid",
    requestedAt: "2026-12-12T07:00:00.000Z",
    expiresAt: "2026-12-12T19:00:00.000Z",
    acceptedAt: null,
    arrivedAt: null,
    completedAt: null,
    cancelledBy: null,
    reasonCode: null,
    chatOpen: false,
    ride: { departureAt: "2026-12-14T07:30:00.000Z", estArrivalAt: "2026-12-14T07:42:00.000Z", status: "available", startAddress: "Abdali, Amman", endAddress: "University of Jordan, Amman", driver: DRIVER, vehicle: { model: "Nissan Leaf", color: "White", type: "electric", plateNumber: null } },
    rating: { given: null, received: null },
    ...overrides,
  };
}

/** The driver's view of a booking: the passenger instead of the driver. */
export function request(overrides: Partial<Booking> = {}): Booking {
  return booking({ passenger: { id: 41, fullName: "Nour Aziz", photoUrl: null, rating: { average: 4.9, count: 18 } }, ...overrides });
}

/** An accepted booking with the chat open, on another driver's ride (Sam Khoury, plate 12-34567). */
export function acceptedBooking(overrides: Partial<Booking> = {}): Booking {
  const base = booking();
  return booking({
    id: 32,
    rideId: 8,
    status: "accepted",
    expiresAt: null,
    acceptedAt: "2026-12-12T07:05:00.000Z",
    chatOpen: true,
    ride: { ...base.ride, driver: { id: 22, fullName: "Sam Khoury", photoUrl: null, rating: { average: 4.8, count: 85 } }, vehicle: { model: "Hyundai Ioniq", color: "Grey", type: "electric", plateNumber: "12-34567" } },
    ...overrides,
  });
}

type ChatMessage = components["schemas"]["ChatMessage"];

export function chatMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 1, senderId: 22, mine: false, body: "Hello", sentAt: "2026-12-12T07:10:00.000Z", ...overrides };
}
