/**
 * Section C: Passenger flow. Mirrors docs/SMOKE_TEST_CHECKLIST.md C1-C17. The booking handshake in depth is section Z.
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import {
  arrowBack,
  forLangs,
  hasText,
  isAt,
  login,
  mockApi,
  openTab,
  press,
  pressRole,
  searchRides,
  startApp,
  tabs,
  type Lang,
  type Tr,
} from "../helpers";

async function atHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
}

describe("C. Passenger flow", () => {
  forLangs("C1", "Home shows the balance, the two active bookings with their real states and the bell", async ({ lang, t }) => {
    await atHome(lang, t);
    expect(hasText(t("12.50 JOD", "12.50 دينار"))).toBe(true);
    expect(hasText("Layla Haddad")).toBe(true);
    expect(hasText("Sam Khoury")).toBe(true);
    // avatar initials, the rating line, and the states
    expect(hasText("SK")).toBe(true);
    expect(hasText("★ 4.8 (85)")).toBe(true);
    expect(hasText(t("Pending", "قيد الانتظار"))).toBe(true);
    expect(hasText(t("Booked", "محجوزة"))).toBe(true);
    // exactly one bell: the one in the app header (not a second one in the page)
    expect(screen.queryAllByLabelText(t("Notifications", "الإشعارات"))).toHaveLength(1);
  });

  forLangs("C2", "A pending booking cannot be chatted yet (the button does nothing); an accepted one can (chatOpen)", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Chat after acceptance", "المراسلة بعد القبول"));
    expect(isAt.home(t)).toBe(true);
    expect(isAt.chat(t)).toBe(false);
    await press(t("Message driver", "مراسلة السائق"));
    expect(isAt.home(t)).toBe(false);
  });

  forLangs("C3", "No bookings: Home says so", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", 200, { data: [], meta: { page: 1, pageSize: 50, hasMore: false } });
    await atHome(lang, t);
    expect(hasText(t("You have no active bookings. Find a ride below.", "ليس لديك حجوزات نشطة. ابحث عن رحلة أدناه."))).toBe(true);
  });

  forLangs("C4", "Open shows the booking, and Back returns to Home", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Open", "فتح"), 0);
    expect(isAt.booking(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/31")).toHaveLength(1);
    await arrowBack(t);
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("C5", "Charge account / View all / View ride history navigate", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Charge account", "شحن المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
    await arrowBack(t);
    await press(t("View all", "عرض الكل"));
    expect(isAt.history(t)).toBe(true);
    await arrowBack(t);
    await press(t("View ride history", "عرض سجل الرحلات"));
    expect(isAt.history(t)).toBe(true);
  });

  forLangs("C6", "'Find a ride' opens the Rides tab", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Find a ride", "ابحث عن رحلة"));
    expect(isAt.rides(t)).toBe(true);
  });

  forLangs("C7", "search with an empty field shows the notice and asks nothing", async ({ lang, t }) => {
    await atHome(lang, t);
    await openTab(tabs.rides(t));
    await press(t("Search rides", "ابحث عن رحلات"));
    expect(hasText(t("Choose both pick-up and drop-off locations first.", "اختر موقعي الانطلاق والوجهة أولاً."))).toBe(true);
    expect(mockApi.calls("GET /rides/search")).toHaveLength(0);
  });

  forLangs("C8", "search with both places shows the matching rides", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    expect(hasText(t("Matching rides", "الرحلات المطابقة"))).toBe(true);
    expect(hasText("Layla Haddad")).toBe(true);
    expect(hasText(t("Seats left 3", "المقاعد المتبقية 3"))).toBe(true);
    expect(hasText(t("0.34 JOD", "0.34 دينار"))).toBe(true);
  });

  forLangs("C9", "opening a ride shows its details: the driver, the vehicle, the fare and the map", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    expect(isAt.rideDetail(t)).toBe(true);
    expect(hasText("Layla Haddad")).toBe(true);
    expect(hasText(/Nissan Leaf · White/)).toBe(true);
    expect(hasText(t("Estimated fare", "الأجرة التقديرية"))).toBe(true);
  });

  forLangs("C10", "payment choice switches between Wallet and Cash", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    expect(screen.getByRole("radio", { name: t("Wallet", "المحفظة"), selected: true })).toBeTruthy();
    await pressRole("radio", t("Cash", "نقداً"));
    expect(screen.getByRole("radio", { name: t("Cash", "نقداً"), selected: true })).toBeTruthy();
  });

  forLangs("C11", "'Request to join' sends the request and opens the pending booking", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    await press(t("Request to join", "طلب الانضمام"));
    expect(isAt.booking(t)).toBe(true);
    expect(mockApi.calls("POST /bookings")).toHaveLength(1);
    expect(hasText(t("Pending", "قيد الانتظار"))).toBe(true);
  });

  forLangs("C12", "Booking shows the chosen payment method", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    await pressRole("radio", t("Cash", "نقداً"));
    await press(t("Request to join", "طلب الانضمام"));
    expect(screen.getByRole("radio", { name: t("Cash", "نقداً"), selected: true })).toBeTruthy();
  });

  forLangs("C13", "Booking: 'Open wallet' then Back returns to Booking", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    await press(t("Request to join", "طلب الانضمام"));
    await press(t("Open wallet", "فتح المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
    await arrowBack(t);
    expect(isAt.booking(t)).toBe(true);
  });

  forLangs("C14", "Booking: 'Back to rides' opens the Rides tab", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    await press(t("Request to join", "طلب الانضمام"));
    await press(t("Back to rides", "العودة للرحلات"));
    expect(isAt.rides(t)).toBe(true);
  });

  forLangs("C15", "passenger Map tab: no trip without an accepted booking; the next accepted ride before it starts", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", 200, { data: [], meta: { page: 1, pageSize: 50, hasMore: false } });
    await atHome(lang, t);
    await openTab(tabs.map(t));
    expect(isAt.mapPassenger(t)).toBe(true);
    expect(hasText(t("No trip in progress", "لا توجد رحلة جارية"))).toBe(true);
    mockApi.reset();
    await openTab(tabs.home(t));
    await openTab(tabs.map(t));
    expect(hasText(/The ride has not started|لم تبدأ الرحلة بعد/)).toBe(true);
    expect(hasText("Sam Khoury")).toBe(true);
  });

  // C16 (the three sample notifications) was replaced by the real notifications: see section U.

  forLangs("C17", "History shows the ended bookings from the server (section PY has the rest)", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("View ride history", "عرض سجل الرحلات"));
    expect(isAt.history(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/mine").some((call) => call.query.status === "past")).toBe(true);
    expect(hasText(t("Completed", "مكتملة"))).toBe(true);
  });
});
