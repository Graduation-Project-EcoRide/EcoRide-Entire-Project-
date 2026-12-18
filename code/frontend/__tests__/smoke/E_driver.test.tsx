/**
 * Section E: Driver flow. Mirrors docs/SMOKE_TEST_CHECKLIST.md E1-E16. E17 is automated only (DI-23). Offering, editing and cancelling rides is section Y.
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import {
  arrowBack,
  forLangs,
  hasText,
  isAt,
  login,
  openApplication,
  openTab,
  press,
  pressRole,
  rows,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";
import { mockApi } from "../mockApi";
import { driverRide, rideSummary } from "../apiFixtures";

async function atDriverHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
}

const createRide = (t: Tr) => press(t("Create new ride", "إنشاء رحلة جديدة"));
const startLabel = (t: Tr) => t("Start location", "موقع الانطلاق");
const destLabel = (t: Tr) => t("Destination", "الوجهة");
const departLabel = (t: Tr) => t("Departure", "المغادرة");
const seatsLabel = (t: Tr) => t("Seats", "المقاعد");

describe("E. Driver flow", () => {
  forLangs("E1b", "Driver home has exactly one notification bell", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    expect(screen.queryAllByLabelText(t("Notifications", "الإشعارات"))).toHaveLength(1);
  });

  forLangs("E1", "Switch role opens Driver home; the four tabs are the same as the passenger's", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    expect(isAt.driverHome(t)).toBe(true);
    for (const name of [tabs.home(t), tabs.messages(t), tabs.activity(t), tabs.settings(t)]) {
      expect(screen.getByRole("tab", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("tab", { name: t("Rides", "الرحلات") })).toBeNull();
    expect(screen.queryByRole("tab", { name: t("Map", "الخريطة") })).toBeNull();
  });

forLangs("E1b", "Switching to Passenger during a ride in progress asks first; Stay keeps Driver, Switch anyway goes on", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    mockApi.on("GET /rides/mine", 200, { data: [rideSummary(driverRide({ status: "in_progress" }))], meta: { page: 1, pageSize: 20, hasMore: false } });
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    expect(hasText(t("A ride is in progress", "هناك رحلة جارية"))).toBe(true);
    expect(mockApi.calls("PATCH /me/mode")).toHaveLength(1);
    await press(t("Stay as Driver", "البقاء كسائق"));
    expect(hasText(t("A ride is in progress", "هناك رحلة جارية"))).toBe(false);
    await press(rows.switchRole(t));
    await press(t("Switch anyway", "بدّل على أي حال"));
    expect(mockApi.calls("PATCH /me/mode")).toHaveLength(2);
    expect(hasText(t("A ride is in progress", "هناك رحلة جارية"))).toBe(false);
  });

  forLangs("E1c", "Switching to Passenger with no ride in progress needs no confirmation", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    expect(hasText(t("A ride is in progress", "هناك رحلة جارية"))).toBe(false);
    expect(mockApi.calls("PATCH /me/mode")).toHaveLength(2);
  });

  forLangs("E2", "Driver home shows the balance, the create button and no sample ride; no greeting header, no rating card", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    expect(hasText(t("12.50 JOD", "12.50 دينار"))).toBe(true);
    expect(hasText(t("Create new ride", "إنشاء رحلة جديدة"))).toBe(true);
    expect(hasText(t("Your rides", "رحلاتك"))).toBe(false);
    expect(hasText(/Good (morning|afternoon|evening)|صباح الخير|مساء الخير/)).toBe(false);
    expect(hasText(t("Rate your trips", "قيّم رحلاتك"))).toBe(false);
    expect(hasText(t("Ride in progress", "رحلة جارية"))).toBe(false);
    expect(hasText(t("You have no upcoming rides. Create one above.", "ليس لديك رحلات قادمة. أنشئ رحلة من الأعلى."))).toBe(true);
    expect(hasText("Northtown Mall")).toBe(false);
  });

  forLangs("E3", "'Create new ride' opens step 1, choosing the start on the map", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await createRide(t);
    expect(isAt.pickStart(t)).toBe(true);
    expect(hasText(t("Choose the start", "اختر نقطة الانطلاق"))).toBe(true);
  });

  forLangs("E7", "'Manage requests' opens requests and the driver's Home tab is highlighted (DI-09)", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Manage requests", "إدارة الطلبات"));
    expect(isAt.requests(t)).toBe(true);
    const selected = screen
      .getAllByRole("tab")
      .filter((tab) => (tab.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
    expect(selected.length).toBe(1);
    expect(screen.getByRole("tab", { name: tabs.home(t), selected: true })).toBeTruthy();
    // the Home tab still goes to Driver home
    await openTab(tabs.home(t));
    expect(isAt.driverHome(t)).toBe(true);
  });

  // E8 (accept and reject) is real now and lives in section Z (Z8).

  forLangs("E9", "the Messages tab opens chat with tabs visible (Driver home has no messages button)", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    expect(hasText(t("Open accepted-ride messages", "فتح رسائل الرحلة المقبولة"))).toBe(false);
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    expect(screen.getByRole("tab", { name: tabs.messages(t), selected: true })).toBeTruthy();
    await openTab(tabs.home(t));
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
  });

  forLangs("E10", "the driver's Activity tab: the rides driven, and Settings has no Ride history row", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await openTab(tabs.activity(t));
    expect(isAt.activity(t)).toBe(true);
    expect(hasText(t("Rides you drove", "الرحلات التي قدتها"))).toBe(true);
    expect(screen.getByRole("tab", { name: tabs.activity(t), selected: true })).toBeTruthy();
    await openTab(tabs.settings(t));
    expect(hasText(t("Ride history", "سجل الرحلات"))).toBe(false);
  });

  forLangs("E12", "'Apply to drive' opens the application form", async ({ lang, t }) => {
    await startApp(lang);
    await openApplication(t);
    expect(isAt.driverApply(t)).toBe(true);
    expect(hasText(t("Vehicle details", "بيانات المركبة"))).toBe(true);
  });

  forLangs("E16", "switching role back opens the passenger Home", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    expect(isAt.home(t)).toBe(true);
    expect(isAt.driverHome(t)).toBe(false);
  });

  forLangs("E17", "vehicle-type pills announce the radio role and the selected type (DI-23)", async ({ lang, t }) => {
    await startApp(lang);
    await openApplication(t);
    const electric = t("Electric", "كهربائية");
    const hybrid = t("Hybrid", "هجينة");
    // Electric is the default
    expect(screen.getByRole("radio", { name: electric, selected: true })).toBeTruthy();
    expect(screen.getByRole("radio", { name: hybrid, selected: false })).toBeTruthy();
    await pressRole("radio", hybrid);
    expect(screen.getByRole("radio", { name: hybrid, selected: true })).toBeTruthy();
    expect(screen.getByRole("radio", { name: electric, selected: false })).toBeTruthy();
  });
});
