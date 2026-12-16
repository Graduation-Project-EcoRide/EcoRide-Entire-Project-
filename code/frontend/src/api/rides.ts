/** The driver's rides (backend phase B14-B15, UC-12, FR14, FR24, UC-22, UC-24, FR18): offer, list, read, edit, cancel. */
import { apiRequest } from "./client";
import type { components } from "./generated/schema";
import type { Place } from "./geo";

export type DriverRide = components["schemas"]["DriverRide"];
export type RideSummary = components["schemas"]["RideSummary"];
export type RideStop = components["schemas"]["RideStop"];
export type DriverCancelReason = "VEHICLE_PROBLEM" | "EMERGENCY" | "SCHEDULE_CHANGE" | "OTHER";

type RideInput = { start: Place; end: Place; stops: Place[]; departureAt: Date; seats: number };

const toBody = (input: RideInput) => ({
  start: input.start,
  end: input.end,
  stops: input.stops,
  departureAt: input.departureAt.toISOString(),
  seats: input.seats,
});

export async function createRide(input: RideInput): Promise<DriverRide> {
  return (await apiRequest("post", "/rides", { body: toBody(input) })).data;
}

/** The ride with its route and booking counts, for the ride's own driver. */
export async function getDriverRide(id: number): Promise<DriverRide> {
  return (await apiRequest("get", "/rides/{id}", { params: { id } })).data as DriverRide;
}

/** The driver's upcoming rides (available, full, in progress), soonest first. */
export async function listUpcomingRides(): Promise<RideSummary[]> {
  return (await apiRequest("get", "/rides/mine", { query: { status: "upcoming", pageSize: 20 } })).data;
}

/** One page of the driver's history (UC-10): the rides that ended, newest first, with the fares of their completed trips. */
export async function rideHistory(page: number): Promise<{ items: RideSummary[]; hasMore: boolean }> {
  const answer = await apiRequest("get", "/rides/mine", { query: { status: "past", page, pageSize: 20 } });
  return { items: answer.data, hasMore: answer.meta.hasMore };
}

/** Edit: before any acceptance everything; after it only the seats, upwards. Send only what changed. */
export async function editRide(id: number, changes: Partial<RideInput>): Promise<DriverRide> {
  const body: Record<string, unknown> = {};
  if (changes.start) body.start = changes.start;
  if (changes.end) body.end = changes.end;
  if (changes.stops) body.stops = changes.stops;
  if (changes.departureAt) body.departureAt = changes.departureAt.toISOString();
  if (changes.seats !== undefined) body.seats = changes.seats;
  return (await apiRequest("patch", "/rides/{id}", { params: { id }, body })).data;
}

export async function cancellationPreview(id: number) {
  return (await apiRequest("get", "/rides/{id}/cancellation-preview", { params: { id } })).data;
}

export async function cancelRide(id: number, reasonCode: DriverCancelReason) {
  return (await apiRequest("post", "/rides/{id}/cancel", { params: { id }, body: { reasonCode } })).data;
}
