/** The trip (backend phases B18-B19, FR16, UC-26, FR11): start, the steps of each passenger, the end, and the driver's last position. */
import { apiRequest } from "./client";

export async function startRide(rideId: number, backgroundLocationGranted: boolean) {
  return (await apiRequest("post", "/rides/{id}/start", { params: { id: rideId }, body: { backgroundLocationGranted } })).data;
}

/** The driver's last position of a ride in progress, for the driver or a passenger on it. NO_LOCATION_YET before the first fix. */
export async function lastLocation(rideId: number) {
  return (await apiRequest("get", "/rides/{id}/location", { params: { id: rideId } })).data;
}

/** The driver is at the passenger's pick-up (within 150 m, else TOO_FAR_FROM_PICKUP with `details.distanceM`). */
export async function markArrived(bookingId: number, at: { lng: number; lat: number }) {
  return (await apiRequest("post", "/bookings/{id}/arrived", { params: { id: bookingId }, body: { lng: at.lng, lat: at.lat } })).data;
}

export async function markOnBoard(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/on-board", { params: { id: bookingId }, body: {} })).data;
}

/** 10 minutes or more after the arrival; earlier is NO_SHOW_TOO_EARLY. The deposit goes to the driver. */
export async function markNoShow(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/no-show", { params: { id: bookingId }, body: {} })).data;
}

/** Drops the passenger off: the fare is final; a wallet fare is charged at once (`paid`). */
export async function dropOff(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/drop-off", { params: { id: bookingId }, body: {} })).data;
}

/** Ends the ride: the remaining passengers are dropped off, those who never boarded are cancelled, the commission is charged. */
export async function endRide(rideId: number) {
  return (await apiRequest("post", "/rides/{id}/end", { params: { id: rideId }, body: {} })).data;
}
