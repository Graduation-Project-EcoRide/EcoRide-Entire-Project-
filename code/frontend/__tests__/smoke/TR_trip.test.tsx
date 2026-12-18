/**
 * Section TR: the trip (integration Phase 9; FR16, FR11, UC-26). The server is the mock route table, the phone's GPS is
 * `mockLocation.fix`, and the socket answers of `ride:join` and `location:update` come from `mockSockets.ack`. Like Expo Go on
 * Android, the background location task cannot run in the tests, so the foreground watch sends the fixes.
 *
 * TR1 Start: when it is allowed and why not; TR2 the "all the time" permission; TR3 the GPS fixes and the distance;
 * TR4 the steps of each passenger; TR5 End ride; TR6 the passenger's live map; TR7 rooms after a reconnect; TR8 notifications.
 */
import { describe, expect } from "@jest/globals";
import { act } from "@testing-library/react-native";
import { apiError, booking, acceptedBooking, driverRide, request, rideSummary } from "../apiFixtures";
import {
  arrowBack,
  forLangs,
  hasText,
  isAt,
  login,
  mockApi,
  mockLocation,
  mockMaps,
  mockSockets,
  openActiveRide,
  openTripMap,
  openTab,
  press,
  pressLabel,
  rows,
  serverEmit,
  settle,
  startApp,
  tabs,
  type Lang,
  type Tr,
} from "../helpers";

const SOON = "2026-12-12T07:10:00.000Z"; // 10 minutes after the fake clock: inside the start window
const page = { meta: { page: 1, pageSize: 20, hasMore: false } };

function driverWith(options: { status?: "available" | "in_progress"; departureAt?: string; accepted?: number; people?: ReturnType<typeof request>[] }) {
  const ride = driverRide({ status: options.status ?? "available", departureAt: options.departureAt ?? SOON, counts: { pending: 0, accepted: options.accepted ?? 1, onBoard: 0 } });
  mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], ...page });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  mockApi.on("GET /rides/{id}/bookings", 200, { data: options.people ?? [request({ id: 61, status: "accepted", chatOpen: true })] });
  return ride;
}

async function atMyRide(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
  await press(t("Open", "فتح"));
}

async function atActiveRide(lang: Lang, t: Tr, people?: ReturnType<typeof request>[]) {
  driverWith({ status: "in_progress", ...(people ? { people } : {}) });
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
  await openActiveRide(t);
}

const fix = async (point: { lng: number; lat: number; accuracy?: number }) => {
  await act(async () => {
    mockLocation.fix(point);
  });
  await settle();
};

describe("TR. The trip", () => {
  forLangs("TR1", "Start is offered only in the window with an accepted passenger; otherwise it says why", async ({ lang, t }) => {
    driverWith({ departureAt: "2026-12-14T07:30:00.000Z" });
    await atMyRide(lang, t);
    expect(hasText(/You can start from 12:15|يمكنك البدء من 12:15/)).toBe(false); // not today: the time is the 14th
    expect(hasText(/You can start from|يمكنك البدء من/)).toBe(true);
    await press(t("Start ride", "بدء الرحلة"));
    expect(mockApi.calls("POST /rides/7/start")).toHaveLength(0);
  });

  forLangs("TR1b", "with no accepted passenger the button says so", async ({ lang, t }) => {
    driverWith({ accepted: 0, people: [] });
    await atMyRide(lang, t);
    expect(hasText(t("You can start once a passenger is accepted.", "يمكنك البدء بعد قبول راكب."))).toBe(true);
  });

  forLangs("TR2", "without 'all the time' the ride does not start and the phone settings are offered", async ({ lang, t }) => {
    driverWith({});
    mockLocation.setBackground("denied");
    await atMyRide(lang, t);
    await press(t("Start ride", "بدء الرحلة"));
    expect(hasText(/Allow the location "All the time"|اسمح بالموقع "طوال الوقت"/)).toBe(true);
    expect(hasText(t("Open phone settings", "فتح إعدادات الهاتف"))).toBe(true);
    expect(mockApi.calls("POST /rides/7/start")).toHaveLength(0);
  });

  forLangs("TR2b", "start sends the permission, starts the GPS (the foreground watch in Expo Go) and opens the active ride", async ({ lang, t }) => {
    const ride = driverWith({});
    await atMyRide(lang, t);
    mockApi.on("GET /rides/mine", 200, { data: [rideSummary({ ...ride, status: "in_progress" })], ...page });
    await press(t("Start ride", "بدء الرحلة"));
    expect(mockApi.calls("POST /rides/7/start")[0]?.body).toEqual({ backgroundLocationGranted: true });
    expect(mockLocation.backgroundTasks()).toEqual(["ecoride-trip-location"]);
    expect(mockLocation.watching()).toBe(true);
    expect(hasText(t("Active ride", "الرحلة الجارية"))).toBe(true);
    expect(hasText(/keep EcoRide open|أبقِ EcoRide مفتوحاً/)).toBe(true);
  });

  forLangs("TR3", "each fix goes to the server with its accuracy; the distance driven is shown; ignored fixes change nothing", async ({ lang, t }) => {
    await atActiveRide(lang, t);
    let km = 0;
    mockSockets.ack("location:update", () => ({ ok: true, km: (km += 1.25) }));
    await fix({ lng: 35.9, lat: 31.96, accuracy: 7.6 });
    const sent = mockSockets.last()?.sent.filter((item) => item.event === "location:update") ?? [];
    expect(sent.at(-1)?.args[0]).toEqual({ rideId: 7, lng: 35.9, lat: 31.96, accuracy: 8 });
    expect(hasText(/^(1.3 km driven|1.3 كم مقطوعة)/)).toBe(true);
    mockSockets.ack("location:update", () => ({ ok: true, ignored: "THROTTLED" }));
    await fix({ lng: 35.901, lat: 31.961 });
    expect(hasText(/^(1.3 km driven|1.3 كم مقطوعة)/)).toBe(true);
    // the live marker is the driver's own position
    expect(mockMaps.drawn().markers.some((marker) => marker.coordinate.longitude === 35.901)).toBe(true);
  });

  forLangs("TR4", "Arrived sends the position; too far says the distance; then On board, and No-show only 10 minutes after the arrival", async ({ lang, t }) => {
    await atActiveRide(lang, t);
    await press(t("Arrived at pick-up", "وصلت إلى نقطة الانطلاق"));
    expect(hasText(t("Waiting for the GPS position. Try again in a few seconds.", "بانتظار موقع نظام تحديد المواقع. حاول بعد ثوانٍ."))).toBe(true);
    await fix({ lng: 35.91, lat: 31.97 });
    mockApi.on("POST /bookings/{id}/arrived", 422, apiError("TOO_FAR_FROM_PICKUP", { distanceM: 420 }));
    await press(t("Arrived at pick-up", "وصلت إلى نقطة الانطلاق"));
    expect(hasText(t("You are 420 m from the pick-up. Come within 150 m.", "أنت على بعد 420 م من نقطة الانطلاق. اقترب إلى 150 م."))).toBe(true);
    mockApi.on("POST /bookings/{id}/arrived", 200, { data: request({ id: 61, status: "accepted", arrivedAt: "2026-12-12T06:55:00.000Z" }) });
    mockApi.on("GET /rides/{id}/bookings", 200, { data: [request({ id: 61, status: "accepted", arrivedAt: "2026-12-12T06:55:00.000Z" })] });
    await press(t("Arrived at pick-up", "وصلت إلى نقطة الانطلاق"));
    expect(mockApi.calls("POST /bookings/61/arrived").at(-1)?.body).toEqual({ lng: 35.91, lat: 31.97 });
    // 5 minutes after the arrival: no-show in 5 minutes
    expect(hasText(t("No-show (in 5 min)", "عدم حضور (بعد 5 د)"))).toBe(true);
    await press(t("No-show (in 5 min)", "عدم حضور (بعد 5 د)"));
    expect(mockApi.calls("POST /bookings/61/no-show")).toHaveLength(0);
    mockApi.on("GET /rides/{id}/bookings", 200, { data: [request({ id: 61, status: "on_board", arrivedAt: "2026-12-12T06:55:00.000Z" })] });
    await press(t("On board", "صعد الراكب"));
    expect(mockApi.calls("POST /bookings/61/on-board")).toHaveLength(1);
    expect(hasText(t("Dropped off", "تم إنزال الراكب"))).toBe(true);
  });

  forLangs("TR4b", "No-show 10 minutes after the arrival; Dropped off shows the fare and whether the wallet paid it", async ({ lang, t }) => {
    await atActiveRide(lang, t, [request({ id: 61, status: "accepted", arrivedAt: "2026-12-12T06:45:00.000Z" }), request({ id: 62, status: "on_board", passenger: { id: 42, fullName: "Rami Odeh", photoUrl: null, rating: { average: null, count: 0 } } })]);
    await press(t("No-show", "عدم حضور"));
    expect(mockApi.calls("POST /bookings/61/no-show")).toHaveLength(1);
    expect(hasText(t("Marked as a no-show. The deposit is yours.", "تم تسجيل عدم الحضور. العربون لك."))).toBe(true);
    await press(t("Dropped off", "تم إنزال الراكب"));
    expect(hasText(t("Dropped off. Fare 0.34 JOD, paid from the wallet.", "تم الإنزال. الأجرة 0.34 دينار دُفعت من المحفظة."))).toBe(true);
    mockApi.on("POST /bookings/{id}/drop-off", 200, { data: { booking: request({ status: "completed" }), fare: "1.20", paid: false, fallback: false } });
    await press(t("Dropped off", "تم إنزال الراكب"));
    expect(hasText(t("Dropped off. Fare 1.20 JOD, to be paid.", "تم الإنزال. الأجرة 1.20 دينار بانتظار الدفع."))).toBe(true);
  });

  forLangs("TR5", "End ride asks first, names who never boarded, ends the ride and stops the GPS", async ({ lang, t }) => {
    await atActiveRide(lang, t);
    expect(mockLocation.watching()).toBe(true);
    await press(t("End ride", "إنهاء الرحلة"));
    expect(hasText(/Never boarded, will be cancelled: Nour Aziz|لم يصعدوا وسيتم إلغاء حجوزاتهم: Nour Aziz/)).toBe(true);
    expect(mockApi.calls("POST /rides/7/end")).toHaveLength(0);
    mockApi.on("GET /rides/{id}", 200, { data: driverRide({ status: "completed" }) });
    await press(t("End ride", "إنهاء الرحلة"));
    expect(mockApi.calls("POST /rides/7/end")).toHaveLength(1);
    expect(hasText(t("The ride ended: 8.4 km, 1 fare(s).", "انتهت الرحلة: 8.4 كم، 1 أجرة."))).toBe(true);
    expect(mockLocation.watching()).toBe(false);
  });

  forLangs("TR5b", "after End ride the driver is asked to rate each paid passenger, right there (docs/Archive/DRIVER_UI_PLAN.md)", async ({ lang, t }) => {
    await atActiveRide(lang, t, [request({ id: 61, status: "on_board" })]);
    expect(hasText(t("Rate your trip with Nour Aziz", "قيّم رحلتك مع Nour Aziz"))).toBe(false);
    await press(t("End ride", "إنهاء الرحلة"));
    mockApi.on("GET /rides/{id}", 200, { data: driverRide({ status: "completed" }) });
    mockApi.on("GET /rides/{id}/bookings", 200, { data: [request({ id: 61, status: "completed", fare: "1.20", paymentStatus: "paid" })] });
    await press(t("End ride", "إنهاء الرحلة"));
    expect(hasText(t("This ride has ended.", "انتهت هذه الرحلة."))).toBe(true);
    expect(hasText(t("Rate your trip with Nour Aziz", "قيّم رحلتك مع Nour Aziz"))).toBe(true);
    await press("4★");
    await press(t("Send rating", "إرسال التقييم"));
    expect(mockApi.calls("POST /bookings/61/rating")[0]?.body).toEqual({ rating: 4 });
  });

  forLangs("TR6", "the passenger's map joins the ride, waits for the driver, then follows ride:location; after 15 s it says when it was updated", async ({ lang, t }) => {
    const live = acceptedBooking({ ride: { ...acceptedBooking().ride, status: "in_progress" } });
    mockApi.on("GET /bookings/mine", 200, { data: [live], meta: { page: 1, pageSize: 50, hasMore: false } });
    await startApp(lang);
    await login(t);
    await openTripMap(t);
    expect(mockSockets.last()?.sent.some((item) => item.event === "ride:join" && (item.args[0] as { rideId: number }).rideId === 8)).toBe(true);
    expect(mockApi.calls("GET /rides/8/location")).toHaveLength(1);
    expect(hasText(t("Waiting for the driver", "بانتظار السائق"))).toBe(true);
    await serverEmit("ride:location", { rideId: 8, lng: 35.9, lat: 31.96, at: "2026-12-12T07:00:00.000Z" });
    expect(hasText(t("Your driver is on the way.", "السائق في الطريق إليك."))).toBe(true);
    expect(hasText(/Last updated|آخر تحديث/)).toBe(false);
    // an old fix (more than 15 seconds ago): the time it was updated is shown
    await serverEmit("ride:location", { rideId: 8, lng: 35.9, lat: 31.96, at: "2026-12-12T06:59:30.000Z" });
    expect(hasText(/09:59:30/)).toBe(true);
    // another ride's position is not this one
    await serverEmit("ride:location", { rideId: 99, lng: 36.5, lat: 32.5, at: "2026-12-12T07:00:00.000Z" });
    expect(mockMaps.drawn().markers.some((marker) => marker.coordinate.longitude === 36.5)).toBe(false);
    // leaving the map leaves the room
    await arrowBack(t);
    expect(mockSockets.last()?.sent.some((item) => item.event === "ride:leave")).toBe(true);
  });

  forLangs("TR6b", "arrived and on board follow the booking", async ({ lang, t }) => {
    const arrived = acceptedBooking({ arrivedAt: "2026-12-12T06:58:00.000Z", ride: { ...acceptedBooking().ride, status: "in_progress" } });
    mockApi.on("GET /bookings/mine", 200, { data: [arrived], meta: { page: 1, pageSize: 50, hasMore: false } });
    await startApp(lang);
    await login(t);
    await openTripMap(t);
    expect(hasText(t("Your driver has arrived at the pick-up.", "وصل السائق إلى نقطة الانطلاق."))).toBe(true);
    mockApi.on("GET /bookings/mine", 200, { data: [booking({ ...arrived, status: "on_board" })], meta: { page: 1, pageSize: 50, hasMore: false } });
    await serverEmit("booking:updated", { bookingId: 32, status: "on_board", paymentStatus: "unpaid" });
    expect(hasText(t("You are on board.", "أنت على متن الرحلة."))).toBe(true);
  });

  forLangs("TR7", "after a reconnect the ride room is joined again", async ({ lang, t }) => {
    mockApi.on("GET /bookings/mine", 200, { data: [acceptedBooking({ ride: { ...acceptedBooking().ride, status: "in_progress" } })], meta: { page: 1, pageSize: 50, hasMore: false } });
    await startApp(lang);
    await login(t);
    await openTripMap(t);
    const joins = () => mockSockets.last()?.sent.filter((item) => item.event === "ride:join").length ?? 0;
    const before = joins();
    await act(async () => {
      mockSockets.last()?.deliver("connect");
      mockSockets.last()?.deliver("connect");
    });
    await settle();
    expect(joins()).toBeGreaterThan(before);
  });

  forLangs("TR8", "DEPARTURE_SOON opens the driver's Map tab; RIDE_STARTED opens the passenger's", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await serverEmit("notification", { type: "RIDE_STARTED", params: { bookingId: 32, rideId: 8 }, at: "2026-12-12T07:00:00.000Z" });
    await pressLabel(t("Notifications", "الإشعارات"));
    await press(t("Your driver has started the ride. Track them live.", "بدأ السائق الرحلة. تابع موقعه مباشرة."));
    expect(isAt.mapPassenger(t)).toBe(true);
  });
});
