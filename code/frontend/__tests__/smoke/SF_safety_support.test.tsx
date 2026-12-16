/**
 * Section SF: safety and support (integration Phase 11; FR22, FR26, UC-08, UC-25). The server is the mock route table; the dialler and
 * the share sheet are React Native's (spied); the file picker is the fake of mockDocumentPicker.
 */
import { describe, expect, jest } from "@jest/globals";
import { Linking, Share } from "react-native";
import { act, screen } from "@testing-library/react-native";
import { acceptedBooking, apiError, booking, driverRide, request, rideSummary } from "../apiFixtures";
import { forLangs, hasText, isAt, login, mockApi, mockDocumentPicker, mockLocation, mockSockets, openActiveRide, openTab, press, pressRole, rows, serverEmit, settle, startApp, tabs, typeInto, type Lang, type Tr } from "../helpers";

async function atAcceptedBooking(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await press(t("Open", "فتح"), 1);
}

const sos = async (t: Tr) => {
  await press(t("SOS", "طوارئ SOS"));
  await press(t("Call 911 now", "اتصل بـ911 الآن"));
};

describe("SF. Safety and support", () => {
  forLangs("SF1", "SOS asks first, then opens the dialler with 911 and alerts Support with the booking", async ({ lang, t }) => {
    const dial = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    dial.mockClear();
    await atAcceptedBooking(lang, t);
    await press(t("SOS", "طوارئ SOS"));
    expect(hasText(t("Call 911 and alert EcoRide?", "الاتصال بالرقم 911 وتنبيه EcoRide؟"))).toBe(true);
    await press(t("Cancel", "إلغاء"), 0);
    expect(mockApi.calls("POST /support/sos")).toHaveLength(0);
    await sos(t);
    expect(dial).toHaveBeenCalledWith("tel:911");
    expect(mockApi.calls("POST /support/sos")[0]?.body).toMatchObject({ bookingId: 32 });
    expect(hasText(t("EcoRide Support was alerted.", "تم تنبيه دعم EcoRide."))).toBe(true);
  });

  forLangs("SF2", "without a connection the SOS is kept and sent when the connection comes back", async ({ lang, t }) => {
    jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await atAcceptedBooking(lang, t);
    mockApi.offline("POST /support/sos");
    await sos(t);
    expect(hasText(t("No connection: the alert will be sent to EcoRide Support as soon as there is one.", "لا يوجد اتصال: سيُرسل التنبيه إلى دعم EcoRide فور توفر الاتصال."))).toBe(true);
    mockApi.on("POST /support/sos", 201, { data: { ticketId: 950 } });
    await act(async () => {
      mockSockets.last()?.deliver("connect");
      mockSockets.last()?.deliver("connect");
    });
    await settle();
    expect(mockApi.calls("POST /support/sos").length).toBe(2);
  });

  forLangs("SF3", "an SOS the server refuses is explained", async ({ lang, t }) => {
    jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await atAcceptedBooking(lang, t);
    mockApi.on("POST /support/sos", 422, apiError("SOS_NOT_AVAILABLE"));
    await sos(t);
    expect(hasText(t("SOS works during an accepted booking or a ride in progress.", "يعمل زر الطوارئ أثناء حجز مقبول أو رحلة جارية."))).toBe(true);
  });

  forLangs("SF4", "the driver's SOS sends the ride and the last position", async ({ lang, t }) => {
    jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const ride = driverRide({ status: "in_progress", counts: { pending: 0, accepted: 1, onBoard: 0 } });
    mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } });
    mockApi.on("GET /rides/{id}", 200, { data: ride });
    mockApi.on("GET /rides/{id}/bookings", 200, { data: [request({ id: 61, status: "on_board" })] });
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    await openActiveRide(t);
    await act(async () => {
      mockLocation.fix({ lng: 35.9, lat: 31.96 });
    });
    await settle();
    await sos(t);
    expect(mockApi.calls("POST /support/sos")[0]?.body).toMatchObject({ rideId: 7, lng: 35.9, lat: 31.96 });
  });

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
