/**
 * Section L: UI parity (automated only).
 *
 * Renders 38 screens in English and in Arabic, normalizes the rendered element
 * tree (every host element, its text, its accessibility props and its FLATTENED
 * styles) and compares a hash of it with the golden file next to this test
 * (L_ui_parity.golden.json). Refactors that must not change the UI (the Phase 2C
 * component extraction) have to keep every hash identical.
 *
 * What this proves: the same elements with the same styles and the same
 * accessibility props are rendered. What it cannot see: how it looks on a
 * device (fonts, icon glyph drawing, real layout). Section I stays manual.
 *
 * THE GOLDEN FILE NEVER CHANGES SILENTLY
 *   - A normal run only compares. A changed, missing or stale entry FAILS.
 *   - To change it on purpose: `npm run test:parity:update`. That prints exactly
 *     which screens/languages changed. Show that list to Amr and get approval
 *     BEFORE committing the golden file (see docs/SMOKE_TEST_CHECKLIST.md).
 *
 * DEBUGGING A FAILURE: set PARITY_DUMP_DIR to a folder (PowerShell:
 *   $env:PARITY_DUMP_DIR="C:\tmp\after"; npx jest __tests__/smoke/L_ui_parity)
 * to write the full normalized tree of every screen as JSON. Dump once on the
 * last good commit and once on your change, then diff the two folders.
 */
import { afterAll, describe, expect, it } from "@jest/globals";
import { StyleSheet } from "react-native";
import { screen } from "@testing-library/react-native";
import { acceptedBooking, apiError, booking, driverRide, request, rideSummary } from "../apiFixtures";
import {
  planRide,
  login,
  makeTr,
  mockApi,
  pickDateTime,
  openDriverChat,
  openTab,
  planSearch,
  press,
  pressLabel,
  pressRole,
  rideSteps,
  searchRides,
  searchSteps,
  rows,
  startApp,
  tabs,
  typeInto,
  wait,
  type Lang,
  type Tr,
  SIGNUP_PASSWORD,
} from "../helpers";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require("fs") as typeof import("fs");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require("path") as typeof import("path");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const crypto = require("crypto") as typeof import("crypto");

const GOLDEN_PATH = path.join(__dirname, "L_ui_parity.golden.json");
const UPDATE = process.env.PARITY_UPDATE === "1";
const DUMP_DIR = process.env.PARITY_DUMP_DIR;

// ---- normalization and hashing ----------------------------------------------
type Json = null | string | number | boolean | Json[] | { [key: string]: Json };

function normalize(node: unknown): Json {
  if (node === null || node === undefined) return null;
  if (typeof node === "string") return node;
  const n = node as { type?: string; props?: Record<string, unknown>; children?: unknown[] };
  const props: Record<string, Json> = {};
  for (const [k, v] of Object.entries(n.props ?? {})) {
    if (typeof v === "function") continue;
    if (k === "style" || k === "contentContainerStyle") {
      props[k] = (StyleSheet.flatten(v as never) as unknown as Json) ?? null;
    } else if (v !== null && typeof v === "object" && "$$typeof" in v) {
      // A React element passed as a prop (the scroll view's refreshControl) links back to its fiber: circular.
      props[k] = "[react element]";
    } else {
      props[k] = v as Json;
    }
  }
  return { type: n.type ?? null, props, children: (n.children ?? []).map(normalize) };
}

function stable(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  const o = v as Record<string, unknown>;
  return (
    "{" +
    Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ":" + stable(o[k]))
      .join(",") +
    "}"
  );
}

const hashOf = (tree: Json) => crypto.createHash("sha256").update(stable(tree)).digest("hex").slice(0, 16);

// ---- golden handling ---------------------------------------------------------
const golden: Record<string, string> = fs.existsSync(GOLDEN_PATH)
  ? (JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8")) as Record<string, string>)
  : {};
const computed: Record<string, string> = {};

// ---- how to reach each screen (UI only) --------------------------------------
type Nav = (lang: Lang, t: Tr) => Promise<void>;
const atHome: Nav = async (l, t) => {
  await startApp(l);
  await login(t);
};
const atSettings: Nav = async (l, t) => {
  await atHome(l, t);
  await openTab(tabs.settings(t));
};
const atDriver: Nav = async (l, t) => {
  await atSettings(l, t);
  await press(rows.switchRole(t));
};
const searched: Nav = async (l, t) => {
  await atHome(l, t);
  await searchRides(l, t);
};

/** The driver with one upcoming ride that has a request waiting and a passenger accepted. */
const driverWithPeople = () => {
  const ride = driverRide({ counts: { pending: 1, accepted: 1, onBoard: 0 } });
  const accepted = request({ id: 61, status: "accepted", acceptedAt: "2026-12-12T06:55:00.000Z", chatOpen: true });
  mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  mockApi.on("GET /rides/{id}/requests", 200, { data: [request({ id: 51 })] });
  mockApi.on("GET /rides/{id}/bookings", 200, { data: [accepted] });
  mockApi.on("GET /bookings/61", 200, { data: accepted });
  mockApi.on("GET /bookings/61/messages", 200, { data: [], meta: { chatOpen: true } });
};

const SCREENS: [string, Nav][] = [
  ["login", async (l) => startApp(l)],
  ["signup", async (l, t) => { await startApp(l); await press(t("Sign up", "إنشاء حساب")); }],
  ["otp", async (l, t) => {
    await startApp(l);
    await press(t("Sign up", "إنشاء حساب"));
    await typeInto(t("Full name", "الاسم الكامل"), "Lina Haddad");
    await typeInto(t("Phone number", "رقم الهاتف"), "0791112222");
    await typeInto(t("Password", "كلمة المرور"), SIGNUP_PASSWORD);
    await press(t("Continue", "متابعة"));
  }],
  ["forgot-phone", async (l, t) => { await startApp(l); await press(t("Forgot password?", "هل نسيت كلمة المرور؟")); }],
  ["forgot-reset", async (l, t) => {
    await startApp(l);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
    await press(t("Continue", "متابعة"));
    await typeInto(t("Verification code", "رمز التحقق"), "12345");
    await press(t("Verify", "تحقق"));
  }],
  ["home", atHome],
  // the passenger's search steps (docs/Archive/PASSENGER_UI_PLAN.md): the pick-up picker with its address loaded, the drop-off picker,
  // then Find a ride with both places (the route loaded) before searching
  ["search-pick-up", async (l, t) => { await atHome(l, t); await pressRole("button", searchSteps.findRide(t)); await wait(450); }],
  ["search-drop-off", async (l, t) => { await atHome(l, t); await pressRole("button", searchSteps.findRide(t)); await wait(450); await press(searchSteps.confirmPickUp(t)); await wait(450); }],
  ["rides", async (l, t) => { await atHome(l, t); await planSearch(l, t); }],
  ["rides-searched", searched],
  ["ride-detail", async (l, t) => { await searched(l, t); await press(t("View ride", "عرض الرحلة")); }],
  ["booking", async (l, t) => {
    await searched(l, t);
    await press(t("View ride", "عرض الرحلة"));
    await press(t("Request to join", "طلب الانضمام"));
  }],
  // an accepted booking (plate, chat), the Home of a passenger with no booking, a rejected booking
  ["booking-accepted", async (l, t) => { await atHome(l, t); await press(t("Open", "فتح"), 1); }],
  ["booking-rejected", async (l, t) => { mockApi.on("GET /bookings/31", 200, { data: booking({ status: "rejected", reasonCode: "PICKUP_TOO_FAR" }) }); await atHome(l, t); await press(t("Open", "فتح"), 0); }],
  ["home-no-bookings", async (l, t) => { mockApi.on("GET /bookings/mine", 200, { data: [], meta: { page: 1, pageSize: 50, hasMore: false } }); await atHome(l, t); }],
  // the trip map, opened from an accepted booking; and Home with a trip under way (its card stands out)
  ["map-passenger", async (l, t) => { await atHome(l, t); await press(t("Open", "فتح"), 1); await press(t("Open the trip map", "فتح خريطة الرحلة")); }],
  ["home-trip-under-way", async (l, t) => {
    mockApi.on("GET /bookings/mine", 200, { data: [booking(), acceptedBooking({ status: "on_board", ride: { ...acceptedBooking().ride, status: "in_progress" } })], meta: { page: 1, pageSize: 50, hasMore: false } });
    await atHome(l, t);
  }],
  ["wallet", async (l, t) => { await atHome(l, t); await press(t("Charge account", "شحن المحفظة")); }],
  ["alerts", async (l, t) => { await atHome(l, t); await pressLabel(t("Notifications", "الإشعارات")); }],
  ["settings", atSettings],
  ["profile", async (l, t) => { await atSettings(l, t); await press("Maya Al-Salem"); }],
  ["security", async (l, t) => { await atSettings(l, t); await press(rows.security(t)); }],
  ["support", async (l, t) => { await atSettings(l, t); await press(rows.help(t)); }],
  // the passenger's Activity tab (it replaced the Map tab and Ride history)
  ["activity-passenger", async (l, t) => { await atHome(l, t); await openTab(tabs.activity(t)); }],
  // the application form (the server says this user never applied) and the status of an approved driver
  ["driver-apply", async (l, t) => { await atSettings(l, t); mockApi.on("GET /driver/profile", 404, apiError("NOT_A_DRIVER")); await press(rows.driverProfile(t)); }],
  ["driver-profile", async (l, t) => { await atSettings(l, t); await press(rows.driverProfile(t)); }],
  ["driver-home", atDriver],
  // the ride steps: the start picker with its address loaded, the destination picker, the route review, then the details
  ["offer-ride", async (l, t) => { await atDriver(l, t); await press(t("Create new ride", "إنشاء رحلة جديدة")); await wait(450); }],
  ["ride-pick-end", async (l, t) => { await atDriver(l, t); await press(t("Create new ride", "إنشاء رحلة جديدة")); await wait(450); await press(rideSteps.confirmStart(t)); await wait(450); }],
  ["ride-route", async (l, t) => { await atDriver(l, t); await planRide(l, t); }],
  // a ride listed on Driver home and opened (the ride is the one of the fixtures), and step 4 of a new ride filled in
  ["driver-home-ride", async (l, t) => { const ride = driverRide(); mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } }); await atDriver(l, t); }],
  ["driver-ride", async (l, t) => { const ride = driverRide(); mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } }); mockApi.on("GET /rides/{id}", 200, { data: ride }); await atDriver(l, t); await press(t("Open", "فتح")); }],
  ["offer-ride-filled", async (l, t) => {
    await atDriver(l, t);
    await planRide(l, t);
    await press(rideSteps.continue(t));
    await pickDateTime(t, t("Departure", "المغادرة"), new Date("2026-12-14T07:30:00Z"));
    await typeInto(t("Seats", "المقاعد"), "2");
  }],
  ["requests", async (l, t) => { await atDriver(l, t); await press(t("Manage requests", "إدارة الطلبات")); }],
  // the driver's Activity tab (it replaced the driver's Map tab; docs/Archive/DRIVER_UI_PLAN.md)
  ["activity", async (l, t) => { await atDriver(l, t); await openTab(tabs.activity(t)); }],
  ["conversation", async (l, t) => { await atHome(l, t); await openDriverChat(t); }],
  // the passenger's Messages: the drivers, and the requests waiting for an answer
  ["messages-passenger", async (l, t) => { await atHome(l, t); await openTab(tabs.messages(t)); }],
  ["messages-passenger-requests", async (l, t) => { await atHome(l, t); await openTab(tabs.messages(t)); await pressRole("button", t("Requests", "الطلبات")); }],
  ["requests-waiting", async (l, t) => { driverWithPeople(); await atDriver(l, t); await press(t("Manage requests", "إدارة الطلبات")); }],
  ["driver-ride-passengers", async (l, t) => { driverWithPeople(); await atDriver(l, t); await press(t("Open", "فتح")); }],
  ["messages-list", async (l, t) => { driverWithPeople(); await atDriver(l, t); await openTab(tabs.messages(t)); }],
  ["logout-dialog", async (l, t) => { await atSettings(l, t); await press(t("Log out", "تسجيل الخروج")); }],
];

describe("L. UI parity (golden)", () => {
  for (const [name, nav] of SCREENS) {
    for (const lang of ["en", "ar"] as const) {
      const key = `${name}|${lang}`;
      it(`L-parity ${name} [${lang}]: rendered tree matches the golden`, async () => {
        await nav(lang, makeTr(lang));
        const tree = normalize(screen.toJSON());
        const hash = hashOf(tree);
        computed[key] = hash;
        if (DUMP_DIR) {
          fs.mkdirSync(DUMP_DIR, { recursive: true });
          fs.writeFileSync(path.join(DUMP_DIR, key.replace("|", "_") + ".json"), JSON.stringify(tree, null, 1));
        }
        if (UPDATE) return;
        if (golden[key] === undefined) {
          throw new Error(
            `UI parity: "${name}" [${lang}] has no golden entry. If this screen is new and approved, run: npm run test:parity:update`,
          );
        }
        if (golden[key] !== hash) {
          throw new Error(
            `UI parity CHANGED for "${name}" [${lang}] (golden ${golden[key]}, now ${hash}). ` +
              `If this is intended and approved, run: npm run test:parity:update and list the changed screens for Amr.`,
          );
        }
        expect(hash).toBe(golden[key]);
      });
    }
  }

  it("L-golden-complete: the golden file has no stale or missing entries", () => {
    if (UPDATE) return;
    const expected = Object.keys(computed).sort();
    const have = Object.keys(golden).sort();
    expect({ stale: have.filter((k) => !(k in computed)), missing: expected.filter((k) => !(k in golden)) }).toEqual({
      stale: [],
      missing: [],
    });
  });

  afterAll(() => {
    if (!UPDATE) return;
    const sorted: Record<string, string> = {};
    for (const k of Object.keys(computed).sort()) sorted[k] = computed[k];
    fs.writeFileSync(GOLDEN_PATH, JSON.stringify(sorted, null, 2) + "\n");
  });
});
