/** The chat of a booking (backend phase B21, FR23): its history and a new message. */
import { apiRequest } from "./client";
import type { components } from "./generated/schema";

export type ChatMessage = components["schemas"]["ChatMessage"];

const PAGE = 100;

/**
 * Every message of the booking, oldest first, read page by page with `after` (a page is full while there may be more), and whether
 * the chat is still open (only while the booking is accepted; the history stays readable after).
 */
export async function loadChat(bookingId: number): Promise<{ messages: ChatMessage[]; chatOpen: boolean }> {
  const messages: ChatMessage[] = [];
  let chatOpen = false;
  for (;;) {
    const page = await apiRequest("get", "/bookings/{id}/messages", { params: { id: bookingId }, query: { after: messages.at(-1)?.id ?? 0, limit: PAGE } });
    messages.push(...page.data);
    chatOpen = page.meta.chatOpen;
    if (page.data.length < PAGE) return { messages, chatOpen };
  }
}

/** Sends a message (1 to 1000 characters; the server trims it). The sender's own devices and the other person get `chat:message`. */
export async function sendMessage(bookingId: number, body: string): Promise<ChatMessage> {
  return (await apiRequest("post", "/bookings/{id}/messages", { params: { id: bookingId }, body: { body } })).data;
}
