/**
 * Section C: Passenger flow. Mirrors docs/SMOKE_TEST_CHECKLIST.md C1-C21 (the passenger UI of docs/Archive/PASSENGER_UI_PLAN.md). The booking handshake in depth is section Z.
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { acceptedBooking, booking, place, searchItem } from "../apiFixtures";
import {
  arrowBack,
  choosePlace,
  forLangs,
  hasText,
  isAt,
  login,
  mockApi,
  openTab,
  planSearch,
  press,
  pressRole,
  rideSteps,
  searchRides,
  searchSteps,
  startApp,
  tabs,
  type Lang,
  type Tr,
  wait,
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

  forLangs("C2", "Home cards have no chat button; Messages has the accepted driver under Drivers and the pending request under Requests", async ({ lang, t }) => {
    await atHome(lang, t);
    expect(hasText(t("Message driver", "مراسلة السائق"))).toBe(false);
    expect(hasText(t("Chat after acceptance", "المراسلة بعد القبول"))).toBe(false);
    await openTab(tabs.messages(t));
    expect(hasText("Sam Khoury")).toBe(true);
    expect(hasText("Layla Haddad")).toBe(false);
    await pressRole("button", t("Requests", "الطلبات"));
    expect(hasText("Layla Haddad")).toBe(true);
    expect(hasText("Sam Khoury")).toBe(false);
    await press("Layla Haddad");
    expect(isAt.conversation(t)).toBe(true);
  });

  forLangs("C3", "No bookings: Home says so", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", 200, { data: [], meta: { page: 1, pageSize: 50, hasMore: false } });
    await atHome(lang, t);
    expect(hasText(t("You have no active bookings. Find a ride above.", "ليس لديك حجوزات نشطة. ابحث عن رحلة من الأعلى."))).toBe(true);
  });

  forLangs("C4", "Open shows the booking, and Back returns to Home", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Open", "فتح"), 0);
    expect(isAt.booking(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/31")).toHaveLength(1);
    await arrowBack(t);
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("C5", "Charge account opens the wallet; past trips are in the Activity tab, not on Home", async ({ lang, t }) => {
    await atHome(lang, t);
    expect(hasText(t("View ride history", "عرض سجل الرحلات"))).toBe(false);
    await press(t("Charge account", "شحن المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
    await arrowBack(t);
    await openTab(tabs.activity(t));
    expect(isAt.activity(t)).toBe(true);
    expect(hasText(t("Your trips", "رحلاتك"))).toBe(true);
  });

  forLangs("C6", "'Find a ride' opens the pick-up on the map, then the drop-off, then Find a ride with both places and the road route", async ({ lang, t }) => {
    await atHome(lang, t);
    await pressRole("button", searchSteps.findRide(t));
    expect(isAt.pickUp(t)).toBe(true);
    await wait(450);
    await choosePlace(rideSteps.search(t), t("Abd", "العب"), place("Abdali", lang).address);
    await press(searchSteps.confirmPickUp(t));
    expect(isAt.dropOff(t)).toBe(true);
    await choosePlace(rideSteps.search(t), t("Univ", "الجامع"), place("University", lang).address);
    await press(searchSteps.confirmDropOff(t));
    expect(isAt.rides(t)).toBe(true);
    expect(hasText(place("Abdali", lang).address)).toBe(true);
    expect(hasText(place("University", lang).address)).toBe(true);
    expect(mockApi.calls("POST /geo/route")).toHaveLength(1);
    expect(mockApi.calls("GET /rides/search")).toHaveLength(0);
  });

  forLangs("C7", "the search steps go back one at a time; changing a place from Find a ride returns there", async ({ lang, t }) => {
    await atHome(lang, t);
    await planSearch(lang, t);
    await press(place("Abdali", lang).address);
    expect(isAt.pickUp(t)).toBe(true);
    await press(searchSteps.confirmPickUp(t));
    expect(isAt.rides(t)).toBe(true);
    await arrowBack(t);
    expect(isAt.dropOff(t)).toBe(true);
    await arrowBack(t);
    expect(isAt.pickUp(t)).toBe(true);
    await arrowBack(t);
    expect(isAt.home(t)).toBe(true);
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

  forLangs("C14", "Booking: 'Back to Home' opens Home", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"));
    await press(t("Request to join", "طلب الانضمام"));
    await press(t("Back to Home", "العودة إلى الرئيسية"));
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("C15", "an accepted booking opens the trip map from Booking; before the ride starts it says so", async ({ lang, t }) => {
    await atHome(lang, t);
    expect(screen.queryByRole("tab", { name: t("Map", "الخريطة") })).toBeNull();
    await press(t("Open", "فتح"), 1);
    await press(t("Open the trip map", "فتح خريطة الرحلة"));
    expect(isAt.mapPassenger(t)).toBe(true);
    expect(hasText(/The ride has not started|لم تبدأ الرحلة بعد/)).toBe(true);
    expect(hasText("Sam Khoury")).toBe(true);
  });

  forLangs("C18", "a trip under way stands out on Home and its Open goes straight to the trip map", async ({ lang, t }) => {
    const running = acceptedBooking({ status: "on_board", ride: { ...acceptedBooking().ride, status: "in_progress" } });
    mockApi.on("GET /bookings/mine", 200, { data: [booking(), running], meta: { page: 1, pageSize: 50, hasMore: false } });
    await atHome(lang, t);
    expect(hasText(t("Your trip is under way", "رحلتك جارية الآن"))).toBe(true);
    await press(t("Open the trip", "فتح الرحلة"));
    expect(isAt.mapPassenger(t)).toBe(true);
    expect(hasText(t("You are on board.", "أنت على متن الرحلة."))).toBe(true);
  });

  const widerSearch = () =>
    mockApi.on("GET /rides/search", 200, {
      data: {
        rides: [],
        alternativeTimes: [],
        nearby: [
          searchItem({ rideId: 7, matchType: "pickup", pickupDistanceM: 120, dropoffDistanceM: 2400, meetPickup: { lng: 35.9066, lat: 31.9641 }, meetDropoff: { lng: 35.8801, lat: 32.0011 } }),
          searchItem({ rideId: 9, matchType: "route", pickupDistanceM: 1800, dropoffDistanceM: 3200, driver: { ...searchItem().driver, id: 23, fullName: "Omar Saleh" } }),
        ],
      },
    });

  forLangs("C19", "no exact ride: the closest rides going your way, grouped, each with the walk at both ends", async ({ lang, t }) => {
    widerSearch();
    await atHome(lang, t);
    await searchRides(lang, t);
    expect(hasText(t("No ride passes near both of your points that day", "لا توجد رحلة تمر قرب نقطتيك في ذلك اليوم"))).toBe(true);
    expect(hasText(t("Passing near your pick-up", "تمر قرب نقطة انطلاقك"))).toBe(true);
    expect(hasText(t("Passing near your drop-off", "تمر قرب وجهتك"))).toBe(false);
    expect(hasText(t("Other rides close to your route", "رحلات أخرى قريبة من مسارك"))).toBe(true);
    expect(hasText(t("120 m from your pick-up · 2.4 km from your drop-off", "120 م من نقطة انطلاقك · 2.4 كم من وجهتك"))).toBe(true);
    expect(hasText("Omar Saleh")).toBe(true);
  });

  forLangs("C20", "a nearby ride is requested at its meeting points, named by the address lookup", async ({ lang, t }) => {
    widerSearch();
    await atHome(lang, t);
    await searchRides(lang, t);
    await press(t("View ride", "عرض الرحلة"), 0);
    expect(hasText(t("This ride does not pass right by you", "هذه الرحلة لا تمر بجانبك تماماً"))).toBe(true);
    expect(mockApi.calls("GET /geo/reverse").some((call) => call.query.lng === "35.9066" && call.query.lat === "31.9641")).toBe(true);
    await press(t("Request to join", "طلب الانضمام"));
    expect(mockApi.calls("POST /bookings")[0]?.body).toMatchObject({
      rideId: 7,
      pickup: { address: rideSteps.street(t), lng: 35.9066, lat: 31.9641 },
      dropoff: { address: rideSteps.street(t), lng: 35.8801, lat: 32.0011 },
    });
    expect(isAt.booking(t)).toBe(true);
  });

  forLangs("C21", "nothing goes your way in the next 7 days: the search says so", async ({ lang, t }) => {
    mockApi.on("GET /rides/search", 200, { data: { rides: [], alternativeTimes: [], nearby: [] } });
    await atHome(lang, t);
    await searchRides(lang, t);
    expect(hasText(t("No ride goes your way in the next 7 days. Try another day, or move the pick-up or drop-off.", "لا توجد رحلة في اتجاهك خلال الأيام السبعة القادمة. جرّب يوماً آخر أو غيّر نقطة الانطلاق أو الوجهة."))).toBe(true);
  });

  // C16 (the three sample notifications) was replaced by the real notifications: see section U.

  forLangs("C17", "Activity shows the ended bookings from the server (section PY has the rest)", async ({ lang, t }) => {
    await atHome(lang, t);
    await openTab(tabs.activity(t));
    expect(isAt.activity(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/mine").some((call) => call.query.status === "past")).toBe(true);
    expect(hasText(t("Completed", "مكتملة"))).toBe(true);
  });
});
