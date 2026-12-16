/** After the trip (backend phase B20, FR09, FR12, FR17, FR19, UC-05, UC-09): pay, cash confirmations, the unpaid report, ratings. */
import { apiRequest } from "./client";

/** Pays an unpaid wallet fare after a top-up. INSUFFICIENT_BALANCE when the balance still cannot cover it. */
export async function payBooking(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/pay", { params: { id: bookingId }, body: {} })).data;
}

/** "I paid in cash" (passenger) or "I was paid" (driver). Paid once both confirmed. */
export async function confirmCash(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/cash/confirm", { params: { id: bookingId }, body: {} })).data;
}

/** The driver says the cash was not received after the passenger confirmed: Support reviews it within 3 days. */
export async function reportUnpaid(bookingId: number) {
  return (await apiRequest("post", "/bookings/{id}/cash/report-unpaid", { params: { id: bookingId }, body: {} })).data;
}

/** 1 to 5 stars and an optional review (up to 500 characters), once, after the trip is paid. */
export async function rateBooking(bookingId: number, rating: number, review: string) {
  const text = review.trim();
  return (await apiRequest("post", "/bookings/{id}/rating", { params: { id: bookingId }, body: { rating, ...(text ? { review: text } : {}) } })).data;
}

/** The paid trips the user has not rated yet, newest first. */
export async function pendingRatings() {
  return (await apiRequest("get", "/ratings/pending", { query: { pageSize: 20 } })).data;
}
