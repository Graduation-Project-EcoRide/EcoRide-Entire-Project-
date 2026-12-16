/** The driver's side of a booking (backend phases B15-B16, UC-14, UC-24, FR15, FR18): a ride's requests and bookings, accept, reject, remove. */
import { apiRequest } from "./client";
import type { Booking } from "./bookings";

export type RejectReason = "PICKUP_TOO_FAR" | "ROUTE_MISMATCH" | "SCHEDULE_CHANGE" | "OTHER";
export type RemoveReason = "VEHICLE_PROBLEM" | "EMERGENCY" | "SCHEDULE_CHANGE" | "PASSENGER_UNREACHABLE" | "OTHER";

/** The pending requests on one of the driver's rides, oldest first, with the passenger (photo, rating) and the time left. */
export async function listRideRequests(rideId: number): Promise<Booking[]> {
  return (await apiRequest("get", "/rides/{id}/requests", { params: { id: rideId } })).data;
}

/** Every booking on the ride, oldest first; `status` keeps one kind. */
export async function listRideBookings(rideId: number, status?: Booking["status"]): Promise<Booking[]> {
  return (await apiRequest("get", "/rides/{id}/bookings", { params: { id: rideId }, ...(status ? { query: { status } } : {}) })).data;
}

/** Takes one seat. When it was the last, the other pending requests are rejected by the server (`autoRejectedIds`). */
export async function acceptBooking(id: number) {
  return (await apiRequest("post", "/bookings/{id}/accept", { params: { id }, body: {} })).data;
}

export async function rejectBooking(id: number, reasonCode: RejectReason) {
  return (await apiRequest("post", "/bookings/{id}/reject", { params: { id }, body: { reasonCode } })).data;
}

/** Removes an accepted passenger before the ride starts: free within 10 minutes of the acceptance, otherwise 1.00 JOD compensation. */
export async function removePassenger(id: number, reasonCode: RemoveReason) {
  return (await apiRequest("post", "/bookings/{id}/remove", { params: { id }, body: { reasonCode } })).data;
}
