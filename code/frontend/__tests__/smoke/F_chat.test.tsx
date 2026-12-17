/**
 * Section F: Chat (integration Phase 8; FR23, FR11). One conversation per accepted booking; the server is the mock route table (the
 * accepted booking 32 starts with two messages) and the live messages are played by `serverEmit`.
 *
 * F1  the history, mine and theirs
 * F2  an empty message is ignored; F3 a message is sent and shown; F4 the 1000-character limit, counted in characters
 * F5  the server's refusals (too long, closed)
 * F6  live messages: shown once, only for this conversation
 * F7  a closed chat keeps its history and says so
 * F8  the history is read page by page
 * F9  the driver's Messages list, a notification, and the other ways in
 * F10 after a lost connection the missed messages are read again; drafts are kept per conversation
 */
import { describe, expect } from "@jest/globals";
import { act, screen } from "@testing-library/react-native";
import { acceptedBooking, apiError, chatMessage, driverRide, request, rideSummary } from "../apiFixtures";
import {
  arrowBack,
  forLangs,
  hasLabel,
  hasText,
  isAt,
  login,
  mockApi,
  mockSockets,
  openDriverChat,
  openTab,
  press,
  pressLabel,
  pressRole,
  rows,
  serverEmit,
  settle,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";

async function atChat(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openDriverChat(t);
}

const messageLabel = (t: Tr) => t("Message", "الرسالة");
const sendName = (t: Tr) => t("Send message", "إرسال الرسالة");

/** The driver, with one accepted passenger (booking 61) on ride 7. */
function driverWithPassenger() {
  const ride = driverRide();
  const passenger = request({ id: 61, status: "accepted", chatOpen: true });
  mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  mockApi.on("GET /rides/{id}/bookings", 200, { data: [passenger] });
  mockApi.on("GET /bookings/61", 200, { data: passenger });
  mockApi.on("GET /bookings/61/messages", 200, { data: [chatMessage({ id: 5, senderId: 41, mine: false, body: "On my way" })], meta: { chatOpen: true } });
}

describe("F. Chat", () => {
  forLangs("F1", "the history of the accepted booking, with the other person on top", async ({ lang, t }) => {
    await atChat(lang, t);
    expect(isAt.conversation(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/32/messages")).toHaveLength(1);
    expect(hasText("I’ll be at the north entrance.")).toBe(true);
    expect(hasText("Thanks, I’ll look for you there.")).toBe(true);
    expect(hasText("Sam Khoury")).toBe(true);
  });

  forLangs("F2", "sending an empty message does nothing", async ({ lang, t }) => {
    await atChat(lang, t);
    await pressRole("button", sendName(t));
    await typeInto(messageLabel(t), "     ");
    await pressRole("button", sendName(t));
    expect(mockApi.calls("POST /bookings/32/messages")).toHaveLength(0);
  });

  forLangs("F3", "sending 'hello' posts it trimmed, shows the bubble and clears the draft", async ({ lang, t }) => {
    await atChat(lang, t);
    await typeInto(messageLabel(t), "  hello  ");
    await pressRole("button", sendName(t));
    expect(mockApi.calls("POST /bookings/32/messages")[0]?.body).toEqual({ body: "hello" });
    expect(hasText("hello")).toBe(true);
    expect(valueOfLabel(messageLabel(t))).toBe("");
  });

  forLangs("F4", "the input stops at 1000 characters, an emoji counts as one, and the counter shows it", async ({ lang, t }) => {
    await atChat(lang, t);
    await typeInto(messageLabel(t), "x".repeat(1500));
    expect(valueOfLabel(messageLabel(t)).length).toBe(1000);
    expect(hasText("1000/1000")).toBe(true);
    await typeInto(messageLabel(t), "😀".repeat(1000));
    expect([...valueOfLabel(messageLabel(t))]).toHaveLength(1000);
    await pressRole("button", sendName(t));
    expect([...(mockApi.calls("POST /bookings/32/messages")[0]?.body as { body: string }).body]).toHaveLength(1000);
  });

  forLangs("F5", "the server's refusals are explained: too long, and closed", async ({ lang, t }) => {
    await atChat(lang, t);
    await typeInto(messageLabel(t), "hello");
    mockApi.on("POST /bookings/{id}/messages", 422, apiError("MESSAGE_TOO_LONG", { max: 1000, length: 1001 }));
    await pressRole("button", sendName(t));
    expect(hasText(t("The message is too long (1,000 characters at most).", "الرسالة طويلة جداً (1000 حرف كحد أقصى)."))).toBe(true);
    // the passenger boarded meanwhile: the chat is closed
    mockApi.on("POST /bookings/{id}/messages", 409, apiError("CHAT_CLOSED"));
    mockApi.on("GET /bookings/{id}/messages", 200, { data: [chatMessage({ id: 1, body: "I’ll be at the north entrance." })], meta: { chatOpen: false } });
    await pressRole("button", sendName(t));
    expect(hasText(t("Chat closed", "المحادثة مغلقة"))).toBe(true);
    expect(hasLabel(messageLabel(t))).toBe(false);
  });

  forLangs("F6", "a live message shows once; one of another conversation is ignored; my own is mine", async ({ lang, t }) => {
    await atChat(lang, t);
    const live = { bookingId: 32, message: { id: 9, senderId: 22, body: "I am outside", sentAt: "2026-12-12T07:20:00.000Z" } };
    await serverEmit("chat:message", live);
    await serverEmit("chat:message", live);
    expect(screen.queryAllByText("I am outside")).toHaveLength(1);
    await serverEmit("chat:message", { bookingId: 99, message: { id: 10, senderId: 22, body: "not for this chat", sentAt: "2026-12-12T07:21:00.000Z" } });
    expect(hasText("not for this chat")).toBe(false);
    // sending: the answer of the server adds the bubble, and the socket echo of the same message does not repeat it
    await typeInto(messageLabel(t), "on my way");
    await pressRole("button", sendName(t));
    const echoed = { bookingId: 32, message: { id: 102, senderId: 1, body: "on my way", sentAt: "2026-12-12T07:22:00.000Z" } };
    await serverEmit("chat:message", echoed);
    expect(screen.queryAllByText("on my way")).toHaveLength(1);
  });

  forLangs("F7", "a closed chat keeps its history readable and shows 'Chat closed'", async ({ lang, t }) => {
    mockApi.on("GET /bookings/{id}/messages", 200, { data: [chatMessage({ id: 1, body: "See you at 8" })], meta: { chatOpen: false } });
    await atChat(lang, t);
    expect(hasText("See you at 8")).toBe(true);
    expect(hasText(t("Chat closed", "المحادثة مغلقة"))).toBe(true);
    expect(hasLabel(messageLabel(t))).toBe(false);
  });

  forLangs("F8", "the history is read page by page with `after`", async ({ lang, t }) => {
    const all = Array.from({ length: 130 }, (_, index) => chatMessage({ id: index + 1, senderId: 22, body: `message ${index + 1}` }));
    mockApi.on("GET /bookings/{id}/messages", (req) => {
      const after = Number(req.query.after ?? 0);
      const limit = Number(req.query.limit ?? 100);
      return { status: 200, body: { data: all.filter((item) => item.id > after).slice(0, limit), meta: { chatOpen: true } } };
    });
    await atChat(lang, t);
    const calls = mockApi.calls("GET /bookings/32/messages");
    expect(calls.map((call) => call.query.after)).toEqual(["0", "100"]);
    expect(hasText("message 130")).toBe(true);
    expect(hasText("message 1")).toBe(true);
  });

  forLangs("F9", "the driver's Messages tab lists the accepted passengers; a conversation opens and Back returns to the list", async ({ lang, t }) => {
    driverWithPassenger();
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    expect(hasText(/No conversations yet|لا توجد محادثات بعد/)).toBe(false);
    expect(hasText("Nour Aziz")).toBe(true);
    await press("Nour Aziz");
    expect(isAt.conversation(t)).toBe(true);
    expect(hasText("On my way")).toBe(true);
    await arrowBack(t);
    expect(hasText("Nour Aziz")).toBe(true);
  });

  forLangs("F9b", "with no conversation the list says so", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    expect(hasText(t("No conversations yet. One starts when you accept a request.", "لا توجد محادثات بعد. تبدأ المحادثة عند قبولك لطلب."))).toBe(true);
  });

  forLangs("F9c", "a CHAT_MESSAGE notification opens that conversation", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await serverEmit("notification", { type: "CHAT_MESSAGE", params: { bookingId: 32, senderName: "Sam Khoury", preview: "I am outside" }, at: "2026-12-12T07:20:00.000Z" });
    await pressLabel(t("Notifications", "الإشعارات"));
    await press("Sam Khoury: I am outside");
    expect(isAt.conversation(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/32/messages")).toHaveLength(1);
  });

  forLangs("F9d", "the booking screen and My ride open the conversation too", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await press(t("Open", "فتح"), 1);
    await press(t("Message driver", "مراسلة السائق"));
    expect(isAt.conversation(t)).toBe(true);
    await arrowBack(t);
    expect(isAt.booking(t)).toBe(true);
  });

  forLangs("F10", "after the socket comes back the missed messages are read again; each conversation keeps its own draft", async ({ lang, t }) => {
    await atChat(lang, t);
    await typeInto(messageLabel(t), "draft one");
    expect(hasText("a message that arrived while offline")).toBe(false);
    mockApi.on("GET /bookings/{id}/messages", 200, { data: [chatMessage({ id: 1, body: "I’ll be at the north entrance." }), chatMessage({ id: 3, body: "a message that arrived while offline" })], meta: { chatOpen: true } });
    const socket = mockSockets.last();
    await act(async () => {
      socket?.deliver("connect");
    });
    await act(async () => {
      socket?.deliver("connect");
    });
    await settle();
    expect(hasText("a message that arrived while offline")).toBe(true);
    // the draft was not lost by the reload
    expect(valueOfLabel(messageLabel(t))).toBe("draft one");
    // leaving and coming back keeps the draft of the conversation
    await arrowBack(t);
    expect(isAt.chat(t) || hasText(t("Drivers", "السائقون"))).toBe(true);
    await press("Sam Khoury");
    expect(valueOfLabel(messageLabel(t))).toBe("draft one");
  });

  forLangs("F11", "a conversation shows the other person's name from the booking", async ({ lang, t }) => {
    mockApi.on("GET /bookings/32", 200, { data: acceptedBooking({ id: 32 }) });
    await atChat(lang, t);
    expect(hasText("Sam Khoury")).toBe(true);
    expect(hasText("★ 4.8 (85)")).toBe(true);
  });
});
