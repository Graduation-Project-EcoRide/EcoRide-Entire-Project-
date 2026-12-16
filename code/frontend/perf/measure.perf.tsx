/**
 * Phase 4 measurements (`npm run perf`). Measurement only: it drives the real app through its UI, exactly as
 * the smoke tests do, and records every React commit through the hook in perf/setup-hook.cjs.
 *
 * Runs on V8 with the test renderer, not on Hermes with native views: render COUNTS are exact, but durations
 * are only meaningful as ratios between scenarios. What only a device can measure is in docs/DEVICE_CHECKS.md.
 *
 * PERF_OUT=<name> writes perf/out/<name>.json (default "baseline"); perf/out is not committed.
 */
import { cleanup, fireEvent, screen } from "@testing-library/react-native";
import fs from "fs";
import path from "path";
import { afterAll, describe, expect, it, jest } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { apiError, place } from "../__tests__/apiFixtures";
import {
  advance,
  arrowBack,
  login,
  makeTr,
  mockApi,
  openTab,
  planRide,
  press,
  rideSteps,
  choosePlace,
  searchRides,
  settle,
  wait,
  pressLabel,
  pressLast,
  pressRole,
  rows,
  SIGNUP_PASSWORD,
  startApp,
  tabs,
  typeInto,
  typeIntoPlaceholder,
  type Tr,
} from "../__tests__/helpers";

type Render = { name: string; reason: string; self: number; inScreen: boolean };
type Commit = { total: number; renders: Render[] };
declare const __PERF__: { start(): void; stop(): Commit[] };

// ---- which component names belong to the app (the rest are React Native internals) -----------------------
const srcRoot = path.resolve(__dirname, "..", "src");
const APP = new Set<string>(["AppShell"]);
(function scan(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) scan(p);
    else if (p.endsWith(".tsx")) {
      const text = fs.readFileSync(p, "utf8");
      for (const m of text.matchAll(/\bfunction ([A-Z]\w*)\(/g)) APP.add(m[1]); // includes memo(function Name(...))
    }
  }
})(srcRoot);

// ---- statistics ---------------------------------------------------------------------------------------------
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

type Summary = {
  commits: number;
  renders: number;
  appRenders: number;
  ms: number; // sum of the commits' render time (ms, V8 + test renderer: relative only)
  outsideShare: number; // share of the render time spent outside the screen's own content (the shell etc.)
  byName: Record<string, string>; // app components that rendered: "count reason,..."
  selfAll: number; // summed self render time (ms)
  selfOutside: number; // part of it outside the screen's own content
  top: string; // the components with the most self render time (ms)
};

function summarize(commits: Commit[]): Summary {
  const all = commits.flatMap((c) => c.renders);
  const app = all.filter((r) => APP.has(r.name));
  const self = all.reduce((s, r) => s + r.self, 0);
  const outside = all.filter((r) => !r.inScreen).reduce((s, r) => s + r.self, 0);
  const byName: Record<string, Record<string, number>> = {};
  for (const r of app) {
    byName[r.name] ||= {};
    byName[r.name][r.reason] = (byName[r.name][r.reason] || 0) + 1;
  }
  const selfByName: Record<string, number> = {};
  for (const r of all) selfByName[r.name] = (selfByName[r.name] || 0) + r.self;
  const top = Object.entries(selfByName).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${round(v)}`).join(", ");
  return {
    selfAll: self,
    selfOutside: outside,
    top,
    commits: commits.length,
    renders: all.length,
    appRenders: app.length,
    ms: round(self, 3), // the summed self render time of every component that rendered
    outsideShare: self > 0 ? round(outside / self) : 0,
    byName: Object.fromEntries(Object.entries(byName).map(([k, v]) => [k, Object.entries(v).map(([r, n]) => `${n} ${r}`).join(", ")])),
  };
}

async function record(action: () => Promise<void>): Promise<Summary> {
  __PERF__.start();
  await action();
  return summarize(__PERF__.stop());
}

// ---- how to reach things (UI only, same steps as the parity test) ------------------------------------------
const en = makeTr("en");
// Unmount and forget the stored session, so the next app start opens Login (a login during a run keeps a session).
const freshDevice = async () => {
  await cleanup();
  await SecureStore.deleteItemAsync("ecoride.userToken");
};

const atHome = async (t: Tr) => {
  await startApp("en");
  await login(t);
};
const atSettings = async (t: Tr) => {
  await atHome(t);
  await openTab(tabs.settings(t));
};
// the application form: the server says this user never applied
const atApplication = async (t: Tr) => {
  await atSettings(t);
  mockApi.on("GET /driver/profile", 404, apiError("NOT_A_DRIVER"));
  await press(rows.driverProfile(t));
};
const atDriver = async (t: Tr) => {
  await atSettings(t);
  await press(rows.switchRole(t));
};
const searched = async (t: Tr) => {
  await atHome(t);
  await searchRides("en", t);
};
const viewRide = async (t: Tr) => {
  await searched(t);
  await press(t("View ride", "عرض الرحلة"));
};
const toSignup = async (t: Tr) => {
  await startApp("en");
  await press(t("Sign up", "إنشاء حساب"));
};
const toOtp = async (t: Tr) => {
  await toSignup(t);
  await typeInto(t("Full name", "الاسم الكامل"), "Lina Haddad");
  await typeInto(t("Phone number", "رقم الهاتف"), "0791112222");
  await typeInto(t("Password", "كلمة المرور"), SIGNUP_PASSWORD);
  await press(t("Continue", "متابعة"));
};
const toForgotReset = async (t: Tr) => {
  await startApp("en");
  await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
  await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
  await press(t("Continue", "متابعة"));
  await typeInto(t("Verification code", "رمز التحقق"), "12345");
  await press(t("Verify", "تحقق"));
};

type Mount = { name: string; pre: (t: Tr) => Promise<void>; last: (t: Tr) => Promise<void> };
const MOUNTS: Mount[] = [
  { name: "login (app start)", pre: async () => {}, last: async () => startApp("en") },
  { name: "signup", pre: async () => startApp("en"), last: async (t) => press(t("Sign up", "إنشاء حساب")) },
  { name: "otp", pre: async (t) => { await toSignup(t); await typeInto(t("Full name", "الاسم الكامل"), "Lina Haddad"); await typeInto(t("Phone number", "رقم الهاتف"), "0791112222"); await typeInto(t("Password", "كلمة المرور"), SIGNUP_PASSWORD); }, last: async (t) => press(t("Continue", "متابعة")) },
  { name: "forgot (phone)", pre: async () => startApp("en"), last: async (t) => press(t("Forgot password?", "هل نسيت كلمة المرور؟")) },
  { name: "forgot (new password)", pre: async (t) => { await startApp("en"); await press(t("Forgot password?", "هل نسيت كلمة المرور؟")); await typeInto(t("Phone number", "رقم الهاتف"), "0790000000"); await press(t("Continue", "متابعة")); await typeInto(t("Verification code", "رمز التحقق"), "12345"); }, last: async (t) => press(t("Verify", "تحقق")) },
  { name: "home", pre: async () => { await startApp("en"); await typeIntoPlaceholder("07X XXX XXXX", "0790000000"); await typeIntoPlaceholder("••••••••", "abc123"); }, last: async (t) => press(t("Login", "تسجيل الدخول")) },
  { name: "rides", pre: atHome, last: async (t) => openTab(tabs.rides(t)) },
  { name: "rides (searched)", pre: async (t) => { await atHome(t); await openTab(tabs.rides(t)); await choosePlace(t("Pick-up location", "موقع الانطلاق"), "Abd", place("Abdali").address); await choosePlace(t("Drop-off location", "الوجهة"), "Univ", place("University").address); }, last: async (t) => press(t("Search rides", "ابحث عن رحلات")) },
  { name: "ride detail", pre: searched, last: async (t) => press(t("View ride", "عرض الرحلة")) },
  { name: "booking", pre: viewRide, last: async (t) => press(t("Request to join", "طلب الانضمام")) },
  { name: "map (passenger)", pre: atHome, last: async (t) => openTab(tabs.map(t)) },
  { name: "wallet", pre: atHome, last: async (t) => press(t("Charge account", "شحن المحفظة")) },
  { name: "alerts", pre: atHome, last: async (t) => pressLabel(t("Notifications", "الإشعارات")) },
  { name: "settings", pre: atHome, last: async (t) => openTab(tabs.settings(t)) },
  { name: "profile", pre: atSettings, last: async () => press("Maya Al-Salem") },
  { name: "security", pre: atSettings, last: async (t) => press(rows.security(t)) },
  { name: "support", pre: atSettings, last: async (t) => press(rows.help(t)) },
  { name: "history", pre: atHome, last: async (t) => press(t("View ride history", "عرض سجل الرحلات")) },
  { name: "driver apply", pre: atSettings, last: async (t) => press(rows.driverProfile(t)) },
  { name: "driver home", pre: atSettings, last: async (t) => press(rows.switchRole(t)) },
  { name: "offer ride", pre: atDriver, last: async (t) => press(t("Create new ride", "إنشاء رحلة جديدة")) },
  { name: "requests", pre: atDriver, last: async (t) => press(t("Manage requests", "إدارة الطلبات")) },
  { name: "map (driver)", pre: atDriver, last: async (t) => openTab(tabs.map(t)) },
  { name: "chat", pre: atHome, last: async (t) => press(t("Message driver", "مراسلة السائق")) },
  { name: "logout dialog", pre: atSettings, last: async (t) => press(t("Log out", "تسجيل الخروج")) },
];

type Field = { name: string; domain: string; pre: (t: Tr) => Promise<void>; type: (t: Tr, value: string) => Promise<void>; text?: string };
const byLabel = (en_: string, ar: string) => async (t: Tr, v: string) => typeInto(t(en_, ar), v);
// step 4 of a new ride (the details), after the start and the destination were chosen on the map
async function atOfferRide(t: Tr) {
  mockApi.reset(); // an earlier field (the application) changed the answers for the driver profile and /me
  await atDriver(t);
  await planRide("en", t);
  await press(rideSteps.continue(t));
  await wait(20);
}
// step 1 of a new ride: the map picker, its address loaded
async function atRidePicker(t: Tr) {
  mockApi.reset();
  await atDriver(t);
  await press(t("Create new ride", "إنشاء رحلة جديدة"));
  await wait(450);
}

const FIELDS: Field[] = [
  { name: "phone (session)", domain: "session", pre: async () => startApp("en"), type: async (_t, v) => typeIntoPlaceholder("07X XXX XXXX", v) },
  { name: "fullName", domain: "auth", pre: toSignup, type: byLabel("Full name", "الاسم الكامل") },
  { name: "password", domain: "auth", pre: toSignup, type: byLabel("Password", "كلمة المرور") },
  { name: "otp", domain: "auth", pre: toOtp, type: byLabel("Verification code", "رمز التحقق"), text: "12345" },
  { name: "newPassword", domain: "auth", pre: toForgotReset, type: byLabel("New password", "كلمة المرور الجديدة") },
  { name: "confirmPassword", domain: "auth", pre: toForgotReset, type: byLabel("Confirm new password", "تأكيد كلمة المرور الجديدة") },
  { name: "pickup", domain: "ride", pre: async (t) => { await atHome(t); await openTab(tabs.rides(t)); }, type: byLabel("Pick-up location", "موقع الانطلاق") },
  { name: "dropoff", domain: "ride", pre: async (t) => { await atHome(t); await openTab(tabs.rides(t)); }, type: byLabel("Drop-off location", "الوجهة") },
  { name: "chatDraft", domain: "chat", pre: async (t) => { await atHome(t); await press(t("Message driver", "مراسلة السائق")); }, type: byLabel("Message", "الرسالة") },
  { name: "nameDraft", domain: "wallet/support", pre: async (t) => { await atSettings(t); await press("Maya Al-Salem"); }, type: byLabel("Full name", "الاسم الكامل") },
  { name: "topUpAmount", domain: "wallet/support", pre: async (t) => { await atHome(t); await press(t("Charge account", "شحن المحفظة")); }, type: byLabel("Amount (JOD)", "المبلغ (دينار)") },
  { name: "supportDescription", domain: "wallet/support", pre: async (t) => { await atSettings(t); await press(rows.help(t)); }, type: byLabel("Describe the issue", "صف المشكلة") },
  { name: "vehicleModel", domain: "driver", pre: atApplication, type: byLabel("Vehicle make and model", "الشركة والطراز") },
  { name: "plateNumber", domain: "driver", pre: atApplication, type: byLabel("Plate number", "رقم اللوحة") },
  { name: "rideSearch (map picker)", domain: "driver", pre: atRidePicker, type: byLabel("Search for a place", "ابحث عن مكان") },
  { name: "seatCount", domain: "driver", pre: atOfferRide, type: byLabel("Seats", "المقاعد") },
];

// ---- results ------------------------------------------------------------------------------------------------
const results: Record<string, unknown> = { note: "V8 + test renderer: counts are exact, ms are relative only" };
const mountResults: Record<string, Summary & { msRuns: number[] }> = {};
const keystrokeResults: Record<string, { domain: string; commitsPerKeystroke: number; rendersPerKeystroke: number; appRendersPerKeystroke: number; msMedian: number; outsideShare: number; byName: Record<string, string> }> = {};
const otherResults: Record<string, unknown> = {};

describe("Phase 4 measurements", () => {
  it("M-mount: render cost of reaching each screen", async () => {
    for (const m of MOUNTS) {
      const runs: Summary[] = [];
      for (let i = 0; i < 3; i++) {
        await m.pre(en);
        runs.push(await record(() => m.last(en)));
        // fresh app for the next run (RNTL cleans up between tests, so unmount explicitly)
        
        await freshDevice();
      }
      const msRuns = runs.map((r) => r.ms);
      const mid = runs[1];
      mountResults[m.name] = { ...mid, ms: round(median(msRuns)), msRuns };
    }
    expect(Object.keys(mountResults).length).toBe(MOUNTS.length);
  });

  it("M-keystroke: cost of one keystroke in every draft field", async () => {
    const RUNS = 3;
    const KEYS = 16;
    const WARMUP = 3;
    for (const f of FIELDS) {
      const text = f.text ?? "abcdefghijklmnop".slice(0, KEYS);
      const steady: Summary[] = [];
      let lastByName: Record<string, string> = {};
      for (let run = 0; run < RUNS; run++) {
        await f.pre(en);
        for (let i = 1; i <= text.length; i++) {
          const sum = await record(() => f.type(en, text.slice(0, i)));
          if (i > Math.min(WARMUP, text.length - 1)) {
            steady.push(sum);
            lastByName = sum.byName;
          }
        }
        await freshDevice();
      }
      // pooled over all steady keystrokes of all runs: less noisy than a median of per-keystroke shares
      const allSelf = steady.reduce((a, x) => a + x.selfAll, 0);
      const outSelf = steady.reduce((a, x) => a + x.selfOutside, 0);
      keystrokeResults[f.name] = {
        domain: f.domain,
        commitsPerKeystroke: median(steady.map((x) => x.commits)),
        rendersPerKeystroke: median(steady.map((x) => x.renders)),
        appRendersPerKeystroke: median(steady.map((x) => x.appRenders)),
        msMedian: round(median(steady.map((x) => x.ms))),
        outsideShare: allSelf > 0 ? round(outSelf / allSelf) : 0,
        byName: lastByName,
      };
    }
    expect(Object.keys(keystrokeResults).length).toBe(FIELDS.length);
  });

  it("M-navigation: back, tab switch, language toggle, logout", async () => {
    
    await viewRide(en);
    otherResults["back (ride detail -> rides)"] = await record(() => arrowBack(en));
    await freshDevice();
    await atHome(en);
    otherResults["tab switch (Home -> Rides)"] = await record(() => openTab(tabs.rides(en)));
    otherResults["tab switch (Rides -> Settings)"] = await record(() => openTab(tabs.settings(en)));
    otherResults["language toggle (Settings, en -> ar)"] = await record(() => press(rows.language(en)));
    await freshDevice();
    await atSettings(en);
    await press(en("Log out", "تسجيل الخروج"));
    otherResults["logout (confirm)"] = await record(() => pressLast(en("Log out", "تسجيل الخروج")));
    await freshDevice();
    expect(Object.keys(otherResults).length).toBeGreaterThan(3);
  });

  describe("OTP ticking (fake timers)", () => {
    it("M-otp: renders per second on the OTP screen", async () => {
      jest.useFakeTimers();
      try {
        await toOtp(en);
        const seconds = 30;
        __PERF__.start();
        for (let i = 0; i < seconds; i++) await advance(1000);
        const s = summarize(__PERF__.stop());
        otherResults["otp tick (per second, over 30 s)"] = {
          commitsPerSecond: round(s.commits / seconds),
          appRendersPerSecond: round(s.appRenders / seconds),
          msPerSecond: round(s.ms / seconds, 3),
          byName: s.byName,
        };
        expect(s.commits).toBeGreaterThan(0);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it("M-chat: typing cost as the chat grows", async () => {
    await atHome(en);
    await press(en("Message driver", "مراسلة السائق"));
    // find the input and the send button once and reuse them: a query per message would measure the testing
    // library (which walks the whole tree on every query), not the app
    const input = screen.getByLabelText(en("Message", "الرسالة"));
    const sendButton = screen.getByRole("button", { name: en("Send message", "إرسال الرسالة") });
    let count = 2; // the two seeded messages
    const out: Record<string, { appRendersPerKeystroke: number; msMedian: number; commitsPerKeystroke: number }> = {};
    const sizes = (process.env.PERF_CHAT || "2,50,200,500").split(",").map(Number);
    for (const target of sizes) {
      while (count < target) {
        await fireEvent.changeText(input, `m${count}`);
        await fireEvent.press(sendButton);
        await settle(); // the message is sent over the (mock) network and shown from the answer
        count += 1;
      }
      const per: Summary[] = [];
      for (let i = 1; i <= 10; i++) per.push(await record(() => fireEvent.changeText(input, "x".repeat(i))));
      const steady = per.slice(3);
      out[String(target)] = {
        commitsPerKeystroke: median(steady.map((x) => x.commits)),
        appRendersPerKeystroke: median(steady.map((x) => x.appRenders)),
        msMedian: round(median(steady.map((x) => x.ms))),
      };
      await fireEvent.changeText(input, ""); // clear the draft
      if (process.env.PERF_HEAP) console.log(`chat ${target}: heap ${Math.round(process.memoryUsage().heapUsed / 1048576)} MB`);
    }
    otherResults["chat typing by message count"] = out;
    expect(Object.keys(out).length).toBe(sizes.length);
  });

  afterAll(() => {
    // ---- the gates, applied mechanically ---------------------------------------------------------------
    const mountMs = Object.entries(mountResults).filter(([k]) => !k.startsWith("login")).map(([, v]) => v.ms);
    const mountMedian = median(mountMs);
    const gates = {
      "a: a keystroke causes more than one commit": Object.entries(keystrokeResults).filter(([, v]) => v.commitsPerKeystroke > 1).map(([k]) => k),
      "b: more than 30% of a keystroke's render time is outside the typed screen": Object.entries(keystrokeResults).filter(([, v]) => v.outsideShare > 0.3).map(([k, v]) => `${k} (${Math.round(v.outsideShare * 100)}%)`),
      [`c: a screen mounts in more than 3x the median (${round(mountMedian)} ms)`]: Object.entries(mountResults).filter(([k, v]) => !k.startsWith("login") && v.ms > 3 * mountMedian).map(([k, v]) => `${k} (${v.ms} ms)`),
      "d: chat typing at 200 messages costs more than 2x the 2-message cost": (() => {
        const c = otherResults["chat typing by message count"] as Record<string, { msMedian: number }> | undefined;
        if (!c) return ["not measured"];
        if (!c["200"] || !c["2"]) return ["not measured"];
        const ratio = c["200"].msMedian / Math.max(c["2"].msMedian, 0.001);
        return ratio > 2 ? [`ratio ${round(ratio)}`] : [];
      })(),
    };
    results.gates = gates;
    results.mount = mountResults;
    results.keystroke = keystrokeResults;
    results.other = otherResults;
    const name = process.env.PERF_OUT || "baseline";
    const dir = path.resolve(__dirname, "out");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(results, null, 2));
    // a readable summary in the terminal
    const lines: string[] = [];
    lines.push(`\n===== PERF SUMMARY (${name}) =====`);
    lines.push("-- keystroke (steady state): commits | component renders | app renders | ms | outside-screen share");
    for (const [k, v] of Object.entries(keystrokeResults)) lines.push(`  ${k.padEnd(20)} ${v.commitsPerKeystroke} | ${v.rendersPerKeystroke} | ${v.appRendersPerKeystroke} | ${v.msMedian} | ${Math.round(v.outsideShare * 100)}%  [${v.domain}]`);
    lines.push("-- mounting a screen: commits | component renders | app renders | ms (median of 3)");
    for (const [k, v] of Object.entries(mountResults)) lines.push(`  ${k.padEnd(24)} ${v.commits} | ${v.renders} | ${v.appRenders} | ${v.ms}   top: ${v.top}`);
    lines.push("-- other");
    for (const [k, v] of Object.entries(otherResults)) lines.push(`  ${k}: ${JSON.stringify(v).slice(0, 260)}`);
    lines.push("-- GATES (empty = not triggered)");
    for (const [k, v] of Object.entries(gates)) lines.push(`  ${k}: ${JSON.stringify(v)}`);
    console.log(lines.join("\n"));
  });
});
