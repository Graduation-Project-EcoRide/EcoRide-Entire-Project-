/** The passenger's side of a booking (backend phases B15-B17, UC-03, UC-04, FR07-FR10): search, request, read, change payment, cancel. */
import { apiRequest } from "./client";
import type { components } from "./generated/schema";
import type { Place } from "./geo";

export type Booking = components["schemas"]["Booking"];
export type SearchItem = components["schemas"]["SearchItem"];
export type PublicRide = components["schemas"]["PublicRide"];
export type PublicProfile = components["schemas"]["PublicProfile"];
export type PaymentMethod = "wallet" | "cash";

/** Rides on one Jordan day (`date`, "YYYY-MM-DD") that pass near both places; `alternativeTimes` when that day has none. */
export async function searchRides(input: { pickup: Place; dropoff: Place; date: string }) {
  return (
    await apiRequest("get", "/rides/search", {
      query: { pickupLng: input.pickup.lng, pickupLat: input.pickup.lat, dropoffLng: input.dropoff.lng, dropoffLat: input.dropoff.lat, date: input.date },
    })
  ).data;
}

/** The ride as a passenger sees it (the driver, the vehicle, the route; no counts). */
export async function getPublicRide(rideId: number): Promise<PublicRide> {
  return (await apiRequest("get", "/rides/{id}", { params: { id: rideId } })).data as PublicRide;
}

/** A user's public profile: name, photo, both rating averages, the latest reviews, the vehicle of an approved driver. */
export async function getPublicProfile(userId: number): Promise<PublicProfile> {
  return (await apiRequest("get", "/users/{id}/profile", { params: { id: userId } })).data;
}

/** Asks for a seat: a pending request that holds the 1.00 JOD deposit from the wallet. */
export async function requestBooking(input: { rideId: number; pickup: Place; dropoff: Place; paymentMethod: PaymentMethod }): Promise<Booking> {
  return (await apiRequest("post", "/bookings", { body: input })).data;
}

/** `active`: the bookings still going on (the home list). `past`: the ones that ended. */
export async function listMyBookings(status: "active" | "past"): Promise<Booking[]> {
  return (await apiRequest("get", "/bookings/mine", { query: { status, pageSize: 50 } })).data;
}

/** One page of the passenger's history (UC-10): the bookings that ended, newest first. */
export async function bookingHistory(page: number): Promise<{ items: Booking[]; hasMore: boolean }> {
  const answer = await apiRequest("get", "/bookings/mine", { query: { status: "past", page, pageSize: 20 } });
  return { items: answer.data, hasMore: answer.meta.hasMore };
}

export async function getBooking(id: number): Promise<Booking> {
  return (await apiRequest("get", "/bookings/{id}", { params: { id } })).data;
}

export async function bookingCancellationPreview(id: number) {
  return (await apiRequest("get", "/bookings/{id}/cancellation-preview", { params: { id } })).data;
}

export async function cancelBooking(id: number) {
  return (await apiRequest("post", "/bookings/{id}/cancel", { params: { id } })).data;
}

/** Wallet or cash, until the fare is paid. */
export async function changePaymentMethod(id: number, paymentMethod: PaymentMethod): Promise<Booking> {
  return (await apiRequest("patch", "/bookings/{id}/payment-method", { params: { id }, body: { paymentMethod } })).data;
}
