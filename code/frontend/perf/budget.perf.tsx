/**
 * Phase 4 budgets (`npm run perf`, not part of test:smoke). Each block guards one optimization with a
 * deterministic number (an import, a render count), never a timing, so it can fail or pass reliably:
 *
 *  - size: the app imports icons from the Ionicons entry only (docs/REFACTORING_HISTORY.md, 4-1)
 *  - keystroke: typing in a field re-renders only the typed screen, not the shell, the router, the tab bar
 *    or the navigation provider (4-2)
 *  - chat: typing in the chat neither re-renders the messages already shown nor makes React walk them (4-4)
 *
 * Later blocks are added next to the optimization they guard.
 */
import fs from "fs";
import path from "path";
import { fireEvent, screen } from "@testing-library/react-native";
import { describe, expect, it } from "@jest/globals";
import {
  login,
  makeTr,
  openDriverChat,
  openTab,
  planRide,
  press,
  pressRole,
  rideSteps,
  searchSteps,
  settle,
  rows,
  startApp,
  tabs,
  typeInto,
  typeIntoPlaceholder,
  wait,
  type Tr,
} from "../__tests__/helpers";

type Render = { name: string; reason: string; self: number; inScreen: boolean };
declare const __PERF__: { start(): void; stop(): { total: number; renders: Render[]; visited: number }[] };

const srcRoot = path.resolve(__dirname, "..", "src");
const files: string[] = [];
(function scan(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) scan(p);
    else if (/\.(ts|tsx)$/.test(p)) files.push(p);
  }
})(srcRoot);
files.push(path.resolve(__dirname, "..", "App.tsx"));

describe("size budget", () => {
  it("S1: icons are imported from the Ionicons entry, never from the whole icon package", () => {
    // `@expo/vector-icons` (the package index) pulls in all 19 icon families and their fonts: 3.89 MB of
    // fonts and 1.46 MB of glyph maps, while the app uses one family (Ionicons, 381 KB).
    const offenders = files
      .filter((f) => /from\s+["']@expo\/vector-icons["']/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(path.resolve(__dirname, ".."), f));
    expect(offenders).toEqual([]);
  });

  it("S2: the only icon family the app imports is Ionicons", () => {
    const families = new Set<string>();
    for (const f of files) {
      for (const m of fs.readFileSync(f, "utf8").matchAll(/from\s+["']@expo\/vector-icons\/([A-Za-z0-9_]+)["']/g)) families.add(m[1]);
    }
    expect([...families].sort()).toEqual(["Ionicons"]);
  });
});

// ---- keystroke budget (4-2) ------------------------------------------------------------------------------
const en = makeTr("en");
const atHome = async (t: Tr) => {
  await startApp("en");
  await login(t);
};
const atSettings = async (t: Tr) => {
  await atHome(t);
  await openTab(tabs.settings(t));
};
const atDriver = async (t: Tr) => {
  await atSettings(t);
  await press(rows.switchRole(t));
};

// The shell, the router, the tab bar and the navigation provider show nothing that a keystroke changes.
const MUST_NOT_RENDER = ["AppShell", "NavigationProvider", "ScreenRouter", "BottomTabs"];

const KEYSTROKE_CASES: { name: string; pre: (t: Tr) => Promise<void>; type: (t: Tr, v: string) => Promise<void> }[] = [
  { name: "place search (passenger pick-up on the map)", pre: async (t) => { await atHome(t); await pressRole("button", searchSteps.findRide(t)); await wait(450); }, type: (t, v) => typeInto(rideSteps.search(t), v) },
  { name: "chat draft (app state, Chat)", pre: async (t) => { await atHome(t); await openDriverChat(t); }, type: (t, v) => typeInto(t("Message", "الرسالة"), v) },
  { name: "top-up amount (app state, Wallet)", pre: async (t) => { await atHome(t); await press(t("Charge account", "شحن المحفظة")); }, type: (t, v) => typeInto(t("Amount (JOD)", "المبلغ (دينار)"), v) },
  { name: "name (app state, Profile)", pre: async (t) => { await atSettings(t); await press("Maya Al-Salem"); }, type: (t, v) => typeInto(t("Full name", "الاسم الكامل"), v) },
  { name: "full name (app state, Sign up)", pre: async (t) => { await startApp("en"); await press(t("Sign up", "إنشاء حساب")); }, type: (t, v) => typeInto(t("Full name", "الاسم الكامل"), v) },
  { name: "seats (app state, Create a ride step 4)", pre: async (t) => { await atDriver(t); await planRide("en", t); await press(rideSteps.continue(t)); }, type: (t, v) => typeInto(t("Seats", "المقاعد"), v) },
  { name: "phone (session, Login)", pre: async () => startApp("en"), type: async (_t, v) => typeIntoPlaceholder("07X XXX XXXX", v) },
];

describe("keystroke budget", () => {
  for (const c of KEYSTROKE_CASES) {
    it(`K1: ${c.name}: one commit, and the shell, router, tab bar and navigation provider do not re-render`, async () => {
      await c.pre(en);
      await c.type(en, "a"); // warm-up
      __PERF__.start();
      await c.type(en, "ab");
      const commits = __PERF__.stop();
      expect(commits.length).toBe(1);
      const rendered = new Set(commits[0].renders.map((r) => r.name));
      expect(MUST_NOT_RENDER.filter((n) => rendered.has(n))).toEqual([]);
      // the typed screen still re-renders: the budget removes waste, not the update itself
      expect(commits[0].renders.some((r) => r.inScreen)).toBe(true);
    });
  }
});

// ---- chat budget (4-4) -----------------------------------------------------------------------------------
describe("chat budget", () => {
  it("C1: a keystroke in the chat renders and walks the same however many messages are shown", async () => {
    await atHome(en);
    await openDriverChat(en);
    // find the input and the send button once and reuse them (a query per message would walk the whole tree)
    const input = screen.getByLabelText(en("Message", "الرسالة"));
    const sendButton = screen.getByRole("button", { name: en("Send message", "إرسال الرسالة") });
    let count = 2; // the two seeded messages

    // renders: components that re-rendered; visited: fibers React walked (reconcile work, even where nothing re-rendered)
    const perKeystroke = async () => {
      await fireEvent.changeText(input, "a"); // warm-up
      __PERF__.start();
      await fireEvent.changeText(input, "ab");
      const commits = __PERF__.stop();
      await fireEvent.changeText(input, "");
      expect(commits.length).toBe(1);
      return { renders: commits[0].renders.length, visited: commits[0].visited };
    };

    const at: Record<number, { renders: number; visited: number }> = {};
    // 3 = the first message already sent (the shell then shows its notice, a constant one-element difference)
    for (const target of [3, 50, 200]) {
      while (count < target) {
        await fireEvent.changeText(input, `m${count}`);
        await fireEvent.press(sendButton);
        await settle(); // the message is sent over the (mock) network and shown from the answer
        count += 1;
      }
      at[target] = await perKeystroke();
    }
    // the typed screen re-renders (input, counter), but the messages already shown neither render nor are walked
    expect(at[50].renders).toBe(at[3].renders);
    expect(at[200].renders).toBe(at[3].renders);
    expect(at[50].visited).toBe(at[3].visited);
    expect(at[200].visited).toBe(at[3].visited);
  });
});
