/**
 * Section PY: after the trip (integration Phase 10; FR09, FR12, FR17, FR19, UC-05, UC-09, UC-10): paying, the cash confirmations, the
 * ratings and the ride history. The server is the mock route table.
 */
import { describe, expect } from "@jest/globals";
import { apiError, booking, driverRide, request, rideSummary } from "../apiFixtures";
import { forLangs, hasText, isAt, login, mockApi, openTab, press, pressLabel, rows, serverEmit, startApp, tabs, typeInto, valueOfLabel, type Lang, type Tr } from "../helpers";

const page = { meta: { page: 1, pageSize: 50, hasMore: false } };

async function atBookingWith(lang: Lang, t: Tr, item: ReturnType<typeof booking>) {
  mockApi.on("GET /bookings/mine", 200, { data: [item], ...page });
  mockApi.on("GET /bookings/{id}", 200, { data: item });
  await startApp(lang);
  await login(t);
  await press(t("Open", "فتح"));
}

async function atDriverRideWith(lang: Lang, t: Tr, people: ReturnType<typeof request>[]) {
  const ride = driverRide({ status: "completed" });
  mockApi.on("GET /rides/mine", 200, { data: [rideSummary({ ...ride, status: "available" })], meta: { page: 1, pageSize: 20, hasMore: false } });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  mockApi.on("GET /rides/{id}/bookings", 200, { data: people });
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
  await press(t("Open", "فتح"));
}

const unpaidWallet = () => booking({ status: "completed", fare: "1.20", paymentStatus: "unpaid", paymentMethod: "wallet", expiresAt: null });

describe("PY. After the trip", () => {
  forLangs("PY1", "an unpaid wallet fare: Pay now; a balance still too low links to the wallet", async ({ lang, t }) => {
    await atBookingWith(lang, t, unpaidWallet());
    expect(hasText(t("Payment due", "الدفع مستحق"))).toBe(true);
    mockApi.on("POST /bookings/{id}/pay", 422, apiError("INSUFFICIENT_BALANCE"));
    await press(t("Pay now", "ادفع الآن"));
    expect(hasText(t("Your available balance is under 1.00 JOD, the deposit. Top up your wallet first.", "رصيدك المتاح أقل من 1.00 دينار، قيمة العربون. اشحن محفظتك أولاً."))).toBe(true);
    await press(t("Open wallet", "فتح المحفظة"), 0);
    expect(isAt.wallet(t)).toBe(true);
  });

  forLangs("PY1b", "Pay now pays and the booking reloads", async ({ lang, t }) => {
    await atBookingWith(lang, t, unpaidWallet());
    mockApi.on("POST /bookings/{id}/pay", 200, { data: { booking: booking({ status: "completed", paymentStatus: "paid" }), fare: "1.20" } });
    await press(t("Pay now", "ادفع الآن"));
    expect(mockApi.calls("POST /bookings/31/pay")).toHaveLength(1);
    expect(hasText(t("Paid. Thank you.", "تم الدفع. شكراً لك."))).toBe(true);
  });

  forLangs("PY2", "an unpaid cash fare: 'I paid in cash' confirms it", async ({ lang, t }) => {
    await atBookingWith(lang, t, booking({ status: "completed", fare: "1.20", paymentStatus: "unpaid", paymentMethod: "cash", expiresAt: null }));
    await press(t("I paid in cash", "دفعت نقداً"));
    expect(mockApi.calls("POST /bookings/31/cash/confirm")).toHaveLength(1);
    expect(hasText(t("Thank you. The driver is asked to confirm.", "شكراً. طُلب من السائق التأكيد."))).toBe(true);
    mockApi.on("POST /bookings/{id}/cash/confirm", 409, apiError("CASH_CONFIRM_NOT_ALLOWED"));
    await press(t("I paid in cash", "دفعت نقداً"));
    expect(mockApi.calls("POST /bookings/31/cash/confirm")).toHaveLength(2);
  });

  forLangs("PY3", "a paid trip not rated yet: stars are required; the rating and the review are sent once", async ({ lang, t }) => {
    await atBookingWith(lang, t, booking({ status: "completed", fare: "1.20", paymentStatus: "paid", expiresAt: null }));
    await press(t("Send rating", "إرسال التقييم"));
    expect(hasText(t("Choose 1 to 5 stars.", "اختر من 1 إلى 5 نجوم."))).toBe(true);
    await press("4★");
    const label = t("Review (optional)", "مراجعة (اختياري)");
    await typeInto(label, "😀".repeat(600));
    expect([...valueOfLabel(label)]).toHaveLength(500);
    await typeInto(label, "  Very clean car  ");
    await press(t("Send rating", "إرسال التقييم"));
    expect(mockApi.calls("POST /bookings/31/rating")[0]?.body).toEqual({ rating: 4, review: "Very clean car" });
  });

  forLangs("PY3b", "a rated trip says how it was rated and offers no rating", async ({ lang, t }) => {
    await atBookingWith(lang, t, booking({ status: "completed", fare: "1.20", paymentStatus: "paid", expiresAt: null, rating: { given: 5, received: null } }));
    expect(hasText(t("You rated this trip 5★.", "قيّمت هذه الرحلة 5★."))).toBe(true);
    expect(hasText(t("Send rating", "إرسال التقييم"))).toBe(false);
  });

  forLangs("PY4", "the driver: a cash fare to confirm or report; a report before the passenger confirmed is explained", async ({ lang, t }) => {
    await atDriverRideWith(lang, t, [request({ id: 61, status: "completed", fare: "1.20", paymentStatus: "unpaid", paymentMethod: "cash" })]);
    expect(hasText(/Cash fare 1\.20 JOD|أجرة نقدية 1\.20 دينار/)).toBe(true);
    mockApi.on("POST /bookings/{id}/cash/report-unpaid", 409, apiError("PASSENGER_NOT_CONFIRMED"));
    await press(t("Report not paid", "الإبلاغ عن عدم الدفع"));
    expect(mockApi.calls("POST /bookings/61/cash/report-unpaid")).toHaveLength(1);
    await press(t("Confirm cash received", "تأكيد استلام النقد"));
    expect(mockApi.calls("POST /bookings/61/cash/confirm")).toHaveLength(1);
    expect(hasText(t("Thank you. The fare is confirmed.", "شكراً. تم تأكيد الأجرة."))).toBe(true);
  });

  forLangs("PY4b", "the driver rates a paid passenger", async ({ lang, t }) => {
    await atDriverRideWith(lang, t, [request({ id: 61, status: "completed", fare: "1.20", paymentStatus: "paid" })]);
    await press("5★");
    await press(t("Send rating", "إرسال التقييم"));
    expect(mockApi.calls("POST /bookings/61/rating")[0]?.body).toEqual({ rating: 5 });
  });

  forLangs("PY5", "the passenger rates the paid trips from the Activity tab, not from Home; rating one removes it", async ({ lang, t }) => {
    mockApi.on("GET /ratings/pending", 200, { data: [{ bookingId: 21, role: "passenger", otherUser: { id: 22, fullName: "Sam Khoury", photoUrl: null }, completedAt: "2026-12-11T08:00:00.000Z" }], meta: { page: 1, pageSize: 20, hasMore: false } });
    await startApp(lang);
    await login(t);
    expect(hasText(t("Rate Sam Khoury", "قيّم Sam Khoury"))).toBe(false);
    await openTab(tabs.activity(t));
    expect(hasText(t("Waiting for your rating", "بانتظار تقييمك"))).toBe(true);
    await press(t("Rate Sam Khoury", "قيّم Sam Khoury"));
    await press("3★");
    mockApi.on("GET /ratings/pending", 200, { data: [], meta: { page: 1, pageSize: 20, hasMore: false } });
    await press(t("Send rating", "إرسال التقييم"));
    expect(mockApi.calls("POST /bookings/21/rating")[0]?.body).toEqual({ rating: 3 });
    expect(hasText(t("Waiting for your rating", "بانتظار تقييمك"))).toBe(false);
  });

  forLangs("PY5b", "the driver rates from the Activity tab, not from Driver home", async ({ lang, t }) => {
    mockApi.on("GET /ratings/pending", 200, { data: [{ bookingId: 61, role: "driver", otherUser: { id: 30, fullName: "Nour Aziz", photoUrl: null }, completedAt: "2026-12-11T08:00:00.000Z" }], meta: { page: 1, pageSize: 20, hasMore: false } });
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    expect(hasText(t("Rate Nour Aziz", "قيّم Nour Aziz"))).toBe(false);
    await openTab(tabs.activity(t));
    expect(hasText(t("Waiting for your rating", "بانتظار تقييمك"))).toBe(true);
    await press(t("Rate Nour Aziz", "قيّم Nour Aziz"));
    await press("5★");
    mockApi.on("GET /ratings/pending", 200, { data: [], meta: { page: 1, pageSize: 20, hasMore: false } });
    await press(t("Send rating", "إرسال التقييم"));
    expect(mockApi.calls("POST /bookings/61/rating")[0]?.body).toEqual({ rating: 5 });
    expect(hasText(t("Waiting for your rating", "بانتظار تقييمك"))).toBe(false);
  });

  forLangs("PY6","the passenger's trips in Activity: outcome, fare, payment and both ratings; empty says so; more pages on request", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.activity(t));
    expect(hasText(/0\.34 JOD · Paid|0\.34 دينار · مدفوعة/)).toBe(true);
    expect(hasText("5★ · 4★")).toBe(true);
    mockApi.on("GET /bookings/mine", (req) => {
      const pageNo = Number(req.query.page ?? 1);
      const items = pageNo === 1 ? [booking({ id: 1, status: "cancelled", reasonCode: "EMERGENCY" })] : [booking({ id: 2, status: "expired" })];
      return { status: 200, body: { data: req.query.status === "past" ? items : [], meta: { page: pageNo, pageSize: 20, hasMore: pageNo === 1 } } };
    });
    await openTab(tabs.home(t));
    await openTab(tabs.activity(t));
    expect(hasText(t("An emergency", "حالة طارئة"))).toBe(true);
    await press(t("Show more", "عرض المزيد"));
    expect(hasText(t("Expired", "منتهية"))).toBe(true);
    expect(hasText(t("Show more", "عرض المزيد"))).toBe(false);
  });

  forLangs("PY6b", "no history says so", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", 200, { data: [], ...page });
    await startApp(lang);
    await login(t);
    await openTab(tabs.activity(t));
    expect(hasText(t("No ride history available", "لا يوجد سجل رحلات"))).toBe(true);
  });

  forLangs("PY7", "the driver's history: the rides that ended with their trips and fares", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    await openTab(tabs.activity(t));
    expect(hasText(t("Rides you drove", "الرحلات التي قدتها"))).toBe(true);
    expect(hasText(/2 · 0\.68 JOD|2 · 0\.68 دينار/)).toBe(true);
    expect(hasText(t("Completed", "مكتملة"))).toBe(true);
  });

  forLangs("PY8", "a payment notification opens the booking (passenger) or My ride (driver)", async ({ lang, t }) => {
    mockApi.on("GET /bookings/{id}", 200, { data: unpaidWallet() });
    await startApp(lang);
    await login(t);
    await serverEmit("notification", { type: "TOP_UP_TO_PAY", params: { bookingId: 31, rideId: 7, fare: "1.20" }, at: "2026-12-12T07:00:00.000Z" });
    await pressLabel(t("Notifications", "الإشعارات"));
    await press(t("Top up your wallet to pay your 1.20 JOD fare", "اشحن محفظتك لدفع أجرتك البالغة 1.20 دينار"));
    expect(isAt.booking(t)).toBe(true);
    expect(hasText(t("Payment due", "الدفع مستحق"))).toBe(true);
  });
});
