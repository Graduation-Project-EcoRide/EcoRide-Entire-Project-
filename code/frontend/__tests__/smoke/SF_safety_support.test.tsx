/**
 * Section SF: safety and support (integration Phase 11; FR22, FR26, UC-08). The server is the mock route table; the share sheet is
 * React Native's (spied); the file picker is the fake of mockDocumentPicker.
 */
import { describe, expect, jest } from "@jest/globals";
import { Share } from "react-native";
import { screen } from "@testing-library/react-native";
import { acceptedBooking, booking, request } from "../apiFixtures";
import { forLangs, hasText, isAt, login, mockApi, mockDocumentPicker, openTab, press, pressRole, rows, serverEmit, startApp, tabs, typeInto, type Lang, type Tr } from "../helpers";

async function atAcceptedBooking(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await press(t("Open", "فتح"), 1);
}

describe("SF. Safety and support", () => {
  forLangs("SF5", "Share trip sends the driver, the vehicle and plate, and the route through the share sheet", async ({ lang, t }) => {
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    share.mockClear();
    await atAcceptedBooking(lang, t);
    await press(t("Share trip", "مشاركة الرحلة"));
    const message = (share.mock.calls[0]?.[0] as { message: string }).message;
    expect(message).toContain("Sam Khoury");
    expect(message).toContain("12-34567");
    expect(message).toContain(acceptedBooking().pickup.address);
  });

  forLangs("SF6", "a cash or no-show dispute needs its booking; choosing one sends it", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", (req) => ({ status: 200, body: { data: req.query.status === "past" ? [booking({ id: 21, status: "completed", paymentMethod: "cash", paymentStatus: "disputed" })] : [], meta: { page: 1, pageSize: 50, hasMore: false } } }));
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.help(t));
    await pressRole("radio", t("A cash payment", "دفع نقدي"));
    await typeInto(t("Describe the issue", "صف المشكلة"), "I paid but the driver says no");
    await press(t("Send request", "إرسال الطلب"));
    expect(hasText(t("Choose the booking this is about.", "اختر الحجز المعني."))).toBe(true);
    expect(mockApi.calls("POST /support/tickets")).toHaveLength(0);
    await pressRole("radio", /#21/);
    await press(t("Send request", "إرسال الطلب"));
    expect(mockApi.calls("POST /support/tickets")[0]?.body).toEqual({ category: "cash_dispute", description: "I paid but the driver says no", bookingId: 21 });
  });

  forLangs("SF7", "evidence (a PDF) makes the request a multipart form", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.help(t));
    mockDocumentPicker.willPick({ uri: "content://docs/receipt.pdf", name: "receipt.pdf", mimeType: "application/pdf", size: 200_000 });
    await press(t("Add evidence (optional)", "إضافة إثبات (اختياري)"));
    expect(hasText("receipt.pdf")).toBe(true);
    await typeInto(t("Describe the issue", "صف المشكلة"), "Charged twice");
    await press(t("Send request", "إرسال الطلب"));
    const parts = Object.fromEntries((mockApi.calls("POST /support/tickets")[0]?.body as { _parts: [string, unknown][] })._parts);
    expect(parts.category).toBe("ride_dispute");
    expect(parts.description).toBe("Charged twice");
    expect(parts.evidence).toBeTruthy();
  });

  forLangs("SF8", "My requests lists the tickets; one opens with its answer, which follows TICKET_RESOLVED", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.help(t));
    await typeInto(t("Describe the issue", "صف المشكلة"), "The fare was charged twice");
    await press(t("Send request", "إرسال الطلب"));
    await press(/^#900 ·/);
    expect(hasText(t("Request #900", "الطلب رقم 900"))).toBe(true);
    expect(hasText(t("Support has not answered yet. You will be notified.", "لم يرد الدعم بعد. سيصلك إشعار."))).toBe(true);
    mockApi.on("GET /support/tickets/{id}", 200, { data: { id: 900, category: "ride_dispute", priority: "normal", status: "resolved", description: "x", resolution: "Refunded 1.20 JOD", createdAt: "2026-12-12T07:00:00.000Z" } });
    await serverEmit("notification", { type: "TICKET_RESOLVED", params: { ticketId: 900 }, at: "2026-12-12T08:00:00.000Z" });
    expect(hasText("Refunded 1.20 JOD")).toBe(true);
  });

  forLangs("SF9", "a no-show booking offers a dispute that opens the form filled in", async ({ lang, t }) => {
    mockApi.on("GET /bookings/{id}", 200, { data: booking({ status: "no_show", expiresAt: null }) });
    await startApp(lang);
    await login(t);
    await press(t("Open", "فتح"), 0);
    await press(t("Dispute the no-show", "الاعتراض على عدم الحضور"));
    expect(isAt.support(t)).toBe(true);
    expect(screen.getByRole("radio", { name: t("A no-show", "عدم حضور"), selected: true })).toBeTruthy();
    expect(hasText(t("About booking #31", "بخصوص الحجز رقم 31")) || hasText(/#31/)).toBe(true);
  });
});
