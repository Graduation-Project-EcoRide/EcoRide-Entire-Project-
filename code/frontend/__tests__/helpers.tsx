/**
 * Shared helpers for the smoke tests.
 *
 * Tests drive the REAL App through its UI only (visible text, labels, roles).
 * They never import or call App internals, so they keep working while App.tsx
 * is split up in the Phase 2 refactoring.
 *
 * The suite runs under the jest-expo ANDROID preset (see package.json "jest"). The backend is the
 * `mockApi` route table (__tests__/mockApi.ts), set up and reset for every test by __tests__/setup.ts.
 */
import React from "react";
import { BackHandler, DeviceEventEmitter, StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { it, jest } from "@jest/globals";
import App from "../App";
import { apiError, place, session, user } from "./apiFixtures";
import { mockApi } from "./mockApi";
import { mockDatePicker } from "./mockDatePicker";
import { mockDocumentPicker } from "./mockDocumentPicker";
import { mockImagePicker } from "./mockImagePicker";
import { mockLocation, mockMaps } from "./mockDevice";
import { mockSockets } from "./mockSocket";

export { mockApi, mockDatePicker, mockDocumentPicker, mockImagePicker, mockLocation, mockMaps, mockSockets };

export type Lang = "en" | "ar";
export type Tr = (en: string, ar: string) => string;

export const makeTr =
  (lang: Lang): Tr =>
  (en, ar) =>
    lang === "ar" ? ar : en;

type Ctx = { lang: Lang; t: Tr };

/** Registers one test per language; the test name starts with the checklist ID. */
export function forLangs(id: string, title: string, fn: (ctx: Ctx) => Promise<void>) {
  for (const lang of ["en", "ar"] as const) {
    it(`${id} [${lang}]: ${title}`, async () => {
      await fn({ lang, t: makeTr(lang) });
    });
  }
}

// ---- Rendering and basic interaction ---------------------------------------

/**
 * Lets the app finish what a press or a render started: answers from the mock backend, secure storage and the
 * state updates after them. Works with real and fake timers.
 */
export async function settle() {
  await act(async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve();
  });
}

/** Play the server: the newest socket receives `event` (inside `act`, so the screen updates). */
export async function serverEmit(event: string, payload: unknown) {
  const socket = mockSockets.last();
  if (!socket) throw new Error("the app has no open socket");
  await act(async () => {
    socket.deliver(event, payload);
  });
}

/** The server sends the signed-in user a notification (docs/socket-events.md). */
export async function pushNotification(type: string, params: Record<string, unknown> = {}) {
  await serverEmit("notification", { type, params, at: "2026-12-12T07:00:00.000Z" });
}

/** Renders the app and waits for the startup session check (a loading view until it is done). */
export async function renderApp() {
  await render(<App />);
  await settle();
}

/** Render and, for Arabic, switch with the in-app toggle on the login screen. */
export async function startApp(lang: Lang) {
  await renderApp();
  if (lang === "ar") await press("العربية");
}

export function hasText(text: string | RegExp): boolean {
  return screen.queryAllByText(text).length > 0;
}

export function hasLabel(label: string | RegExp): boolean {
  return screen.queryAllByLabelText(label).length > 0;
}

/** Press the element whose visible text matches (exact string or regex). */
export async function press(text: string | RegExp, index = 0) {
  const all = screen.getAllByText(text);
  await fireEvent.press(all[index]);
  await settle();
}

/** Press the LAST match (e.g. a button that repeats a static text above it). */
export async function pressLast(text: string | RegExp) {
  const all = screen.getAllByText(text);
  await fireEvent.press(all[all.length - 1]);
  await settle();
}

export async function pressLabel(label: string | RegExp, index = 0) {
  const all = screen.getAllByLabelText(label);
  await fireEvent.press(all[index]);
  await settle();
}

export async function pressRole(role: "button" | "tab" | "radio" | "switch" | "checkbox", name: string | RegExp) {
  await fireEvent.press(screen.getByRole(role, { name }));
  await settle();
}

/**
 * Choose a date and time in the app's own sheet (src/components/DateTimeField.tsx), as a person does: open the field,
 * "Other date" (the system calendar: `mockDatePicker`), then the three wheels (AM or PM, the hour, the minute in 5-minute
 * steps; a row is tapped, which moves its wheel), then Confirm. A row outside the limits is disabled and does nothing.
 * With `confirm: false` the sheet stays open (to check that a choice outside the limits cannot be confirmed).
 */
export async function pickDateTime(t: Tr, label: string, date: Date, { confirm = true } = {}) {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (date.getMinutes() % 5 !== 0) throw new Error("the sheet offers minutes in steps of 5");
  await pressLabel(label);
  mockDatePicker.willPick(date);
  await pressLabel(t("Other date", "تاريخ آخر"));
  const hours = date.getHours();
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  await pressLabel(hours < 12 ? t("AM", "صباحاً") : t("PM", "مساءً"));
  await pressLabel(t(`Hour ${h12}`, `الساعة ${h12}`));
  await pressLabel(t(`Minute ${pad(date.getMinutes())}`, `الدقيقة ${pad(date.getMinutes())}`));
  if (confirm) await press(t("Confirm", "تأكيد"));
}

/** Type into a field found by accessibility label (= visible field label). */
export async function typeInto(label: string | RegExp, value: string) {
  await fireEvent.changeText(screen.getByLabelText(label), value);
}

export async function typeIntoPlaceholder(placeholder: string | RegExp, value: string) {
  await fireEvent.changeText(screen.getByPlaceholderText(placeholder), value);
}

export function valueOfLabel(label: string | RegExp): string {
  return String(screen.getByLabelText(label).props.value ?? "");
}

export function valueOfPlaceholder(placeholder: string | RegExp): string {
  return String(screen.getByPlaceholderText(placeholder).props.value ?? "");
}

// ---- Android hardware Back --------------------------------------------------

/**
 * Simulates the Android hardware Back key.
 *
 * Under the Android preset React Native's real BackHandler.android is used:
 * the key is the "hardwareBackPress" device event, handlers run
 * last-registered-first, and if none returns true RN calls BackHandler.exitApp().
 *
 * Returns true if the press would have LEFT the app (no handler consumed it).
 */
export async function hardwareBack(): Promise<boolean> {
  const exitApp = jest.spyOn(BackHandler, "exitApp").mockImplementation(() => {});
  try {
    await act(async () => {
      DeviceEventEmitter.emit("hardwareBackPress");
    });
    return exitApp.mock.calls.length > 0;
  } finally {
    exitApp.mockRestore();
  }
}

/** On-screen back arrow in the app header. */
export async function arrowBack(t: Tr) {
  await pressLabel(t("Back", "رجوع"));
}

/**
 * The back arrow on auth sub-screens (sign up, OTP, forgot password). It has the
 * same accessibility label as the header arrow on the rest of the app; the
 * header is not rendered on auth screens, so the label is unique there.
 */
export async function authArrowBack(t: Tr) {
  await pressLabel(t("Back", "رجوع"));
}

export async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

// ---- Common flows -----------------------------------------------------------

/** The phone fields' placeholder (a Jordanian mobile in its local form). */
export const PHONE_PLACEHOLDER = "07X XXX XXXX";
export const PHONE = "0790000000";
export const PASSWORD = "abc123";
/** A NEW password (sign-up and reset): 8-64 characters with at least one letter and one digit (backend rule, D1). */
export const SIGNUP_PASSWORD = "Abcdefgh1234!";

/** Log in through the Login screen. The mock backend answers with the default user (a passenger) unless told otherwise. */
export async function login(t: Tr) {
  await typeIntoPlaceholder(PHONE_PLACEHOLDER, PHONE);
  await typeIntoPlaceholder("••••••••", PASSWORD);
  await press(t("Login", "تسجيل الدخول"));
}

/** Log in as a user with these backend fields (for example `{ lastMode: "driver" }`). */
export async function signInAs(t: Tr, overrides: Parameters<typeof session>[0]) {
  mockApi.on("POST /auth/login", 200, { data: session(overrides) });
  await login(t);
}

export async function openTab(name: string) {
  await pressRole("tab", name);
}

export const tabs = {
  home: (t: Tr) => t("Home", "الرئيسية"),
  settings: (t: Tr) => t("Settings", "الإعدادات"),
  messages: (t: Tr) => t("Messages", "الرسائل"),
  // the third tab of both roles (docs/Archive/DRIVER_UI_PLAN.md, docs/Archive/PASSENGER_UI_PLAN.md)
  activity: (t: Tr) => t("Activity", "النشاط"),
};

/** The passenger's conversation with the accepted driver (Sam Khoury), from the Messages tab: Home has no chat button. */
export async function openDriverChat(t: Tr) {
  await openTab(tabs.messages(t));
  await press("Sam Khoury");
}

/** The passenger's trip under way is a card in My bookings on Home: "Open the trip" opens the trip map. */
export const openTripMap = (t: Tr) => press(t("Open the trip", "فتح الرحلة"));

/** The ride in progress is a card in My rides on Driver home: its Open button opens the active ride. */
export const openActiveRide = (t: Tr) => press(t("Open", "فتح"));

/** Settings tab -> row titles. */
export const rows = {
  switchRole: (t: Tr) => t("Switch role", "تبديل الدور"),
  // the row of a user who never applied (or was rejected); an approved or pending driver sees `driverProfile`
  applyToDrive: (t: Tr) => t("Apply to drive", "التقديم كسائق"),
  driverProfile: (t: Tr) => t("Driver profile", "ملف السائق"),
  wallet: (t: Tr) => t("Wallet", "المحفظة"),
  notifications: (t: Tr) => t("Notifications", "الإشعارات"),
  location: (t: Tr) => t("Location services", "خدمات الموقع"),
  security: (t: Tr) => t("Password & security", "كلمة المرور والأمان"),
  help: (t: Tr) => t("Help & support", "المساعدة والدعم"),
  language: (t: Tr) => t("Language", "اللغة"),
};

/** A passenger who never applied, on the application form (Settings > Apply to drive). */
export async function openApplication(t: Tr) {
  mockApi.on("GET /driver/profile", 404, apiError("NOT_A_DRIVER"));
  mockApi.on("GET /me", 200, { data: user({ driver: null }) });
  await signInAs(t, { driver: null });
  await openTab(tabs.settings(t));
  await press(rows.applyToDrive(t));
}

/** The top-up form, filled in the way a user does (the date and the screenshot come from the fake pickers). */
export async function fillTopUp(t: Tr, overrides: { amount?: string; reference?: string; picked?: boolean } = {}) {
  const { amount = "10", reference = "CQ-123456", picked = true } = overrides;
  await typeInto(t("Amount (JOD)", "المبلغ (دينار)"), amount);
  await typeInto(t("CliQ reference number", "رقم مرجع كليك"), reference);
  if (picked) {
    await pickDateTime(t, t("When you sent the transfer", "وقت إرسال التحويل"), new Date("2026-12-12T06:00:00Z"));
    mockImagePicker.willPick({ uri: "file:///proofs/transfer.png", mimeType: "image/png", fileSize: 200_000 });
    await press(t("Add transfer evidence", "إضافة إثبات التحويل"));
  }
}

/** "Is the user currently on screen X?" via text that exists only there. */
export const isAt = {
  login: (t: Tr) => hasText(t("Login", "تسجيل الدخول")) && hasText(t("Forgot password?", "هل نسيت كلمة المرور؟")),
  // the passenger home: its Find a ride button's hint (Driver home has the Create ride one)
  home: (t: Tr) => hasText(t("Pick-up, drop-off and day", "الانطلاق والوجهة واليوم")),
  // Find a ride, step 3 of the search: the day and the Search button
  rides: (t: Tr) => hasText(t("Search rides", "ابحث عن رحلات")),
  pickUp: (t: Tr) => hasText(searchSteps.confirmPickUp(t)),
  dropOff: (t: Tr) => hasText(searchSteps.confirmDropOff(t)),
  rideDetail: (t: Tr) => hasText(t("Available seats", "المقاعد المتاحة")),
  booking: (t: Tr) => hasText(t("Back to Home", "العودة إلى الرئيسية")),
  settings: (t: Tr) => hasText(t("Preferences", "التفضيلات")),
  wallet: (t: Tr) => hasText(t("Request a CliQ top-up", "طلب شحن عبر كليك")),
  alerts: (t: Tr) => hasText(t("This list shows the notifications that arrived since you opened the app.", "تعرض هذه القائمة الإشعارات التي وصلت منذ فتح التطبيق.")),
  profile: (t: Tr) => hasText(t("Profile photo", "الصورة الشخصية")),
  security: (t: Tr) => hasText(t("Log out on all devices", "تسجيل الخروج على جميع الأجهزة")),
  changePassword: (t: Tr) => hasText(t("Save new password", "حفظ كلمة المرور")) && hasLabel(t("Current password", "كلمة المرور الحالية")),
  changePhone: (t: Tr) => hasLabel(t("New phone number", "رقم الهاتف الجديد")) || hasText(t("Confirm new number", "تأكيد الرقم الجديد")),
  deleteAccount: (t: Tr) => (hasText(t("Delete my account", "حذف حسابي")) || hasText(t("Send code", "إرسال الرمز"))) && hasText(/Deleting your account|يؤدي حذف حسابك/),
  support: (t: Tr) => hasText(t("What can we help with?", "بماذا يمكننا مساعدتك؟")),
  // the application form, or the status of a driver who applied (what the screen shows follows the server)
  driverApply: (t: Tr) => hasText(t("Vehicle details", "بيانات المركبة")) || hasText(t("Your vehicle", "مركبتك")) || hasText(t("Your application is being reviewed", "طلبك قيد المراجعة")) || hasText(t("Your application was rejected", "تم رفض طلبك")),
  driverHome: (t: Tr) => hasText(t("Route, time and seats, then publish", "المسار والوقت والمقاعد ثم انشر")),
  // the ride steps: the start and destination pickers, the route review, the details (step 4)
  pickStart: (t: Tr) => hasText(t("Confirm start", "تأكيد الانطلاق")),
  pickEnd: (t: Tr) => hasText(t("Confirm destination", "تأكيد الوجهة")),
  pickStop: (t: Tr) => hasText(t("Confirm stop", "تأكيد المحطة")),
  rideRoute: (t: Tr) => hasText(t("Continue", "متابعة")) && hasText(t("Add a stop (optional)", "إضافة محطة (اختياري)")),
  offerRide: (t: Tr) => hasText(t("Publish ride", "نشر الرحلة")),
  // with no request waiting the list says so (the mock backend has none unless a test adds one)
  requests: (t: Tr) => hasText(t("No requests are waiting for you.", "لا توجد طلبات بانتظارك.")),
  // the Messages tab, for both roles: its two-section switch (Passengers or Drivers, then Requests)
  chat: (t: Tr) => hasText(t("Requests", "الطلبات")) && hasText(/^(Passengers|Drivers|الركاب|السائقون)$/),
  conversation: (t: Tr) => hasLabel(t("Message", "الرسالة")) || hasText(t("Chat closed", "المحادثة مغلقة")),
  mapPassenger: (t: Tr) => hasText(t("Trip map", "خريطة الرحلة")),
  activity: (t: Tr) => hasText(t("Your past rides and ratings", "رحلاتك السابقة وتقييماتك")),
  activeRide: (t: Tr) => hasText(/End ride|إنهاء الرحلة|This ride has ended|انتهت هذه الرحلة/),
  driverRide: (t: Tr) => hasText(t("Seats free", "المقاعد الشاغرة")),
};

// ---- Style inspection (RTL evidence only) ----------------------------------

/** Flattened styles of an element and all its ancestors, nearest first. */
export function ancestorStyles(start: { props: Record<string, unknown>; parent: unknown }): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let node = start as { props: Record<string, unknown>; parent: unknown } | null;
  while (node) {
    const flat = StyleSheet.flatten(node.props?.style as never) as Record<string, unknown> | undefined;
    if (flat) out.push(flat);
    // ScrollView applies its content container style via this prop
    const content = StyleSheet.flatten(node.props?.contentContainerStyle as never) as Record<string, unknown> | undefined;
    if (content) out.push(content);
    node = (node.parent as typeof node) ?? null;
  }
  return out;
}

// ---- Places (the address search) -------------------------------------------

/** Waits `ms` of real time (the clock is fake, the timers are not): the place search asks the server 400 ms after the last key. */
export async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await settle();
}

/** Types into a place field, waits for the suggestions and chooses the one with this address. */
export async function choosePlace(label: string, typed: string, address: string) {
  await typeInto(label, typed);
  await wait(450);
  await press(address);
}

/** The passenger's search steps (docs/Archive/PASSENGER_UI_PLAN.md): the pick-up and drop-off pickers. */
export const searchSteps = {
  findRide: (t: Tr) => t("Find a ride", "ابحث عن رحلة"),
  confirmPickUp: (t: Tr) => t("Confirm pick-up", "تأكيد نقطة الانطلاق"),
  confirmDropOff: (t: Tr) => t("Confirm drop-off", "تأكيد الوجهة"),
};

/**
 * Steps 1-2 of a ride search, from the passenger's Home: the pick-up (Abdali) and the drop-off (University), each found with the
 * map's search and confirmed. Ends on Find a ride (the day and Search rides).
 */
export async function planSearch(lang: Lang, t: Tr) {
  await openTab(tabs.home(t));
  await pressRole("button", searchSteps.findRide(t));
  await wait(450);
  await choosePlace(rideSteps.search(t), t("Abd", "العب"), place("Abdali", lang).address);
  await press(searchSteps.confirmPickUp(t));
  await choosePlace(rideSteps.search(t), t("Univ", "الجامع"), place("University", lang).address);
  await press(searchSteps.confirmDropOff(t));
}

/** A ride search from the passenger's Home: the pick-up (Abdali) and the drop-off (University) on the map, then "Search rides". */
export async function searchRides(lang: Lang, t: Tr) {
  await planSearch(lang, t);
  await press(t("Search rides", "ابحث عن رحلات"));
}

// ---- The ride steps (the map picker) ----------------------------------------

export const rideSteps = {
  confirmStart: (t: Tr) => t("Confirm start", "تأكيد الانطلاق"),
  confirmEnd: (t: Tr) => t("Confirm destination", "تأكيد الوجهة"),
  confirmStop: (t: Tr) => t("Confirm stop", "تأكيد المحطة"),
  search: (t: Tr) => t("Search for a place", "ابحث عن مكان"),
  myLocation: (t: Tr) => t("My location", "موقعي"),
  addStop: (t: Tr) => t("Add a stop (optional)", "إضافة محطة (اختياري)"),
  continue: (t: Tr) => t("Continue", "متابعة"),
  /** The address the mock backend gives for any point (GET /geo/reverse). */
  street: (t: Tr) => t("Al-Hariri Avenue, Amman", "شارع الرفيق، عمّان"),
};

/** Whether the button with this name is disabled. */
export function isDisabled(name: string | RegExp): boolean {
  return screen.getByRole("button", { name }).props.accessibilityState?.disabled === true;
}

/** The user drags the picker's map to `point` and lets go; the address is asked 400 ms later. */
export async function dragMap(point: { lng: number; lat: number }) {
  await act(async () => {
    mockMaps.drag(point);
  });
  await wait(450);
}

/** The user taps the picker's map at `point`; the camera moves there and the address is asked 400 ms later. */
export async function tapMap(point: { lng: number; lat: number }) {
  await act(async () => {
    mockMaps.tap(point);
  });
  await wait(450);
}

/**
 * Steps 1-3 of a new ride, from Driver home: the start at the phone's position (Abdali, named by GET /geo/reverse), the
 * destination found with the map's search (University). Ends on the route review.
 */
export async function planRide(lang: Lang, t: Tr) {
  await press(t("Create new ride", "إنشاء رحلة جديدة"));
  await wait(450);
  await press(rideSteps.confirmStart(t));
  await choosePlace(rideSteps.search(t), t("Univ", "الجامع"), place("University", lang).address);
  await press(rideSteps.confirmEnd(t));
}
