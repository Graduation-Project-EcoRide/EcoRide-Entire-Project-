/** Support and safety (backend phases B22-B23, UC-08, FR22, FR26): tickets with optional evidence and the user's tickets. */
import { File } from "expo-file-system";
import { apiRequest } from "./client";
import type { components } from "./generated/schema";

export type SupportCategory = components["schemas"]["SupportTicketBody"]["category"];
export type SupportTicket = components["schemas"]["SupportTicket"];
export type TicketSummary = components["schemas"]["SupportTicketSummary"];

/** A new support request; with `evidenceUri` (a JPEG, PNG or PDF of at most 5 MB) it is sent as a multipart form. The answer's id is the reference. */
export async function createTicket(input: { category: SupportCategory; description: string; bookingId?: number; rideId?: number; evidenceUri?: string }) {
  if (!input.evidenceUri) {
    const { evidenceUri: _ignored, ...body } = input;
    return (await apiRequest("post", "/support/tickets", { body })).data;
  }
  const form = new FormData();
  form.append("category", input.category);
  form.append("description", input.description);
  if (input.bookingId !== undefined) form.append("bookingId", String(input.bookingId));
  if (input.rideId !== undefined) form.append("rideId", String(input.rideId));
  form.append("evidence", new File(input.evidenceUri) as unknown as Blob);
  return (await apiRequest("post", "/support/tickets", { form })).data;
}

export async function myTickets(): Promise<TicketSummary[]> {
  return (await apiRequest("get", "/support/tickets/mine", { query: { pageSize: 50 } })).data;
}

export async function getTicket(id: number): Promise<SupportTicket> {
  return (await apiRequest("get", "/support/tickets/{id}", { params: { id } })).data;
}