/**
 * Section G: Back destinations, tested with BOTH the on-screen arrow and the
 * Android hardware Back key, in both languages. Mirrors checklist G1-G13.
 */
import { describe, expect, it } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import {
  arrowBack,
  forLangs,
  hardwareBack,
  hasLabel,
  isAt,
  login,
  makeTr,
  openTab,
  press,
  pressRole,
  pressLabel,
  rows,
  openDriverChat,
  searchRides,
  searchSteps,
  startApp,
  tabs,
  typeInto,
  type Lang,
  type Tr,
} from "../helpers";

type Method = "arrow" | "hardware";

const atHome = async (lang: Lang, t: Tr) => {
  await startApp(lang);
  await login(t);
};
const atSettings = async (lang: Lang, t: Tr) => {
  await atHome(lang, t);
  await openTab(tabs.settings(t));
};
const atDriverHome = async (lang: Lang, t: Tr) => {
  await atSettings(lang, t);
  await press(rows.switchRole(t));
};
const toRideDetail = async (lang: Lang, t: Tr) => {
  await atHome(lang, t);
  await searchRides(lang, t);
  await press(t("View ride", "عرض الرحلة"));
};

type Case = {
  id: string;
  title: string;
  setup: (lang: Lang, t: Tr) => Promise<void>;
  dest: (t: Tr) => boolean;
};

const cases: Case[] = [
  { id: "G1", title: "Ride details -> Rides", setup: toRideDetail, dest: isAt.rides },
  {
    id: "G2",
    title: "Booking -> Ride details",
    setup: async (l, t) => {
      await toRideDetail(l, t);
      await press(t("Request to join", "طلب الانضمام"));
    },
    dest: isAt.rideDetail,
  },
  {
    id: "G3",
    title: "Wallet (from Home) -> Home",
    setup: async (l, t) => {
      await atHome(l, t);
      await press(t("Charge account", "شحن المحفظة"));
    },
    dest: isAt.home,
  },
  {
    id: "G4",
    title: "Wallet (from Settings) -> Settings",
    setup: async (l, t) => {
      await atSettings(l, t);
      await press(rows.wallet(t));
    },
    dest: isAt.settings,
  },
  {
    id: "G5",
    title: "Notifications (bell) -> previous screen (Home)",
    setup: async (l, t) => {
      await atHome(l, t);
      await pressLabel(t("Notifications", "الإشعارات"));
    },
    dest: isAt.home,
  },
  {
    id: "G6",
    title: "Search pick-up (from Home) -> Home",
    setup: async (l, t) => {
      await atHome(l, t);
      await pressRole("button", searchSteps.findRide(t));
    },
    dest: isAt.home,
  },
  {
    id: "G7a",
    title: "Profile -> Settings",
    setup: async (l, t) => {
      await atSettings(l, t);
      await press("Maya Al-Salem");
    },
    dest: isAt.settings,
  },
  {
    id: "G7b",
    title: "Security -> Settings",
    setup: async (l, t) => {
      await atSettings(l, t);
      await press(rows.security(t));
    },
    dest: isAt.settings,
  },
  {
    id: "G7c",
    title: "Support -> Settings",
    setup: async (l, t) => {
      await atSettings(l, t);
      await press(rows.help(t));
    },
    dest: isAt.settings,
  },
  {
    id: "G8",
    title: "Driver apply -> Settings",
    setup: async (l, t) => {
      await atSettings(l, t);
      await press(rows.driverProfile(t));
    },
    dest: isAt.settings,
  },
  {
    id: "G9",
    title: "Create ride -> Driver home",
    setup: async (l, t) => {
      await atDriverHome(l, t);
      await press(t("Create new ride", "إنشاء رحلة جديدة"));
    },
    dest: isAt.driverHome,
  },
  {
    id: "G10",
    title: "Conversation (passenger, from the Messages tab) -> Messages",
    setup: async (l, t) => {
      await atHome(l, t);
      await openDriverChat(t);
    },
    dest: isAt.chat,
  },
  {
    id: "G11",
    title: "Trip map (from Booking) -> Booking",
    setup: async (l, t) => {
      await atHome(l, t);
      await press(t("Open", "فتح"), 1);
      await press(t("Open the trip map", "فتح خريطة الرحلة"));
    },
    dest: isAt.booking,
  },
];

describe("G. Back destinations", () => {
  for (const c of cases) {
    for (const lang of ["en", "ar"] as const) {
      for (const method of ["arrow", "hardware"] as Method[]) {
        it(`${c.id} [${lang}] [${method}]: ${c.title}`, async () => {
          const t = makeTr(lang);
          await c.setup(lang, t);
          if (method === "arrow") {
            await arrowBack(t);
          } else {
            const exited = await hardwareBack();
            expect(exited).toBe(false);
          }
          expect(c.dest(t)).toBe(true);
        });
      }
    }
  }

  // G12: root screens have no arrow and hardware Back leaves the app.
  const roots: [string, (l: Lang, t: Tr) => Promise<void>, (t: Tr) => boolean][] = [
    ["Home", atHome, isAt.home],
    [
      "Messages (passenger)",
      async (l, t) => {
        await atHome(l, t);
        await openTab(tabs.messages(t));
      },
      isAt.chat,
    ],
    [
      "Activity (passenger)",
      async (l, t) => {
        await atHome(l, t);
        await openTab(tabs.activity(t));
      },
      isAt.activity,
    ],
    ["Settings", atSettings, isAt.settings],
    ["Driver home", atDriverHome, isAt.driverHome],
    [
      "Messages (driver)",
      async (l, t) => {
        await atDriverHome(l, t);
        await openTab(tabs.messages(t));
      },
      isAt.chat,
    ],
    [
      "Activity",
      async (l, t) => {
        await atDriverHome(l, t);
        await openTab(tabs.activity(t));
      },
      isAt.activity,
    ],
    [
      "Requests",
      async (l, t) => {
        await atDriverHome(l, t);
        await press(t("Manage requests", "إدارة الطلبات"));
      },
      isAt.requests,
    ],
  ];
  for (const [name, setup, check] of roots) {
    for (const lang of ["en", "ar"] as const) {
      it(`G12 [${lang}]: root screen "${name}" has no arrow; hardware Back leaves the app`, async () => {
        const t = makeTr(lang);
        await setup(lang, t);
        expect(check(t)).toBe(true);
        expect(hasLabel(t("Back", "رجوع"))).toBe(false);
        const exited = await hardwareBack();
        expect(exited).toBe(true);
        expect(check(t)).toBe(true);
      });
    }
  }

  forLangs("G13", "each bottom tab opens its tab (passenger)", async ({ lang, t }) => {
    await atHome(lang, t);
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    await openTab(tabs.activity(t));
    expect(isAt.activity(t)).toBe(true);
    await openTab(tabs.settings(t));
    expect(isAt.settings(t)).toBe(true);
    await openTab(tabs.home(t));
    expect(isAt.home(t)).toBe(true);
    expect(screen.getByRole("tab", { name: tabs.home(t), selected: true })).toBeTruthy();
  });

  it("G13 [driver]: each bottom tab opens its tab (driver)", async () => {
    const t = makeTr("en");
    await atDriverHome("en", t);
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    await openTab(tabs.activity(t));
    expect(isAt.activity(t)).toBe(true);
    await openTab(tabs.settings(t));
    expect(isAt.settings(t)).toBe(true);
    await openTab(tabs.home(t));
    expect(isAt.driverHome(t)).toBe(true);
  });
});
