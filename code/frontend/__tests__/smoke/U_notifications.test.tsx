/**
 * Section U: the live connection and the notifications (integration Phase 2). The server is played by the fake
 * socket (__tests__/mockSocket.ts); the clock is fixed at 10:00 in Jordan unless a test moves it.
 *
 * U1  the socket opens with the token after sign-in and closes at logout
 * U2  a refused token ends the session; a server-closed socket reconnects
 * U3  no notifications: empty state and no dot
 * U4  a notification shows the dot, then the list (text in both languages), and reading clears the dot
 * U5  newest first, at most 100, a sender's own chat text and unknown types, rejection reasons translated
 * U6  a card opens its screen (or Home when its screen is built in a later phase)
 * U7  the list belongs to the signed-in user
 * U8  a maintenance announcement is a banner on the home screens until dismissed
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { act, screen } from "@testing-library/react-native";
import { session } from "../apiFixtures";
import {
  arrowBack,
  forLangs,
  hasText,
  isAt,
  login,
  makeTr,
  mockApi,
  mockSockets,
  openTab,
  press,
  pressLabel,
  pressLast,
  pushNotification,
  renderApp,
  settle,
  signInAs,
  startApp,
  tabs,
  typeInto,
  type Lang,
  type Tr,
} from "../helpers";

const dots = () => screen.queryAllByTestId("unread-dot").length;
const openAlerts = async (t: Tr) => pressLabel(t("Notifications", "الإشعارات"));
const topUp = (t: Tr, amount: string) => t(`Your top-up of ${amount} JOD was approved`, `تمت الموافقة على شحن ${amount} دينار`);

async function signedIn(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
}

describe("U. Live connection and notifications", () => {
  it("U1: the socket opens with the token after sign-in and closes at logout", async () => {
    const t = makeTr("en");
    await renderApp();
    expect(mockSockets.count()).toBe(0);
    await login(t);
    expect(mockSockets.open()).toHaveLength(1);
    expect(mockSockets.last()?.url).toBe("http://api.test");
    expect(mockSockets.last()?.options.auth?.token).toBe("test-token");
    await openTab(tabs.settings(t));
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    expect(mockSockets.open()).toHaveLength(0);
  });

  it("U1b: a stored session opens the socket at startup", async () => {
    await SecureStore.setItemAsync("ecoride.userToken", "stored-token");
    await renderApp();
    expect(mockSockets.last()?.options.auth?.token).toBe("stored-token");
  });

  forLangs("U2a", "a socket refused as UNAUTHENTICATED ends the session with a notice", async ({ lang, t }) => {
    await signedIn(lang, t);
    expect(isAt.home(t)).toBe(true);
    const socket = mockSockets.last();
    await act(async () => {
      socket?.deliver("connect_error", new Error("UNAUTHENTICATED"));
    });
    await settle();
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your session ended. Log in again.", "انتهت جلستك. سجّل الدخول مجدداً."))).toBe(true);
    expect(mockSockets.open()).toHaveLength(0);
  });

  forLangs("U2c", "a suspension: the session ends and Login says the account is suspended, with the reason", async ({ lang, t }) => {
    await signedIn(lang, t);
    // the server sends the notification first, then revokes the session (the refusal itself has no reason)
    await pushNotification("ACCOUNT_SUSPENDED", { reason: "Repeated late cancellations" });
    await act(async () => {
      mockSockets.last()?.deliver("connect_error", new Error("UNAUTHENTICATED"));
    });
    await settle();
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your account was suspended: Repeated late cancellations", "تم إيقاف حسابك: Repeated late cancellations"))).toBe(true);
    expect(hasText(t("Your session ended. Log in again.", "انتهت جلستك. سجّل الدخول مجدداً."))).toBe(false);
  });

  forLangs("U2d", "a ban: Login says the account was banned, with the reason", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("ACCOUNT_BANNED", { reason: "Fraud" });
    await act(async () => {
      mockSockets.last()?.deliver("connect_error", new Error("UNAUTHENTICATED"));
    });
    await settle();
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your account was banned: Fraud", "تم حظر حسابك: Fraud"))).toBe(true);
    expect(hasText(t("Your session ended. Log in again.", "انتهت جلستك. سجّل الدخول مجدداً."))).toBe(false);
  });

  it("U2b: a socket the server closed is opened again; another error keeps the session", async () => {
    const t = makeTr("en");
    await renderApp();
    await login(t);
    const socket = mockSockets.last();
    if (!socket) throw new Error("no socket");
    socket.connected = false;
    await act(async () => {
      socket.deliver("disconnect", "io server disconnect");
    });
    expect(socket.connected).toBe(true);
    await act(async () => {
      socket.deliver("connect_error", new Error("xhr poll error"));
    });
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("U2c", "a password change: the server closes the socket and refuses the old token before it answers; the session stays", async ({ lang, t }) => {
    await signedIn(lang, t);
    const old = mockSockets.last();
    mockApi.on("POST /me/password", () => {
      // what the backend does: revoke the old token, close this device's socket, then answer with a new token
      old?.deliver("disconnect", "io server disconnect");
      old?.deliver("connect_error", new Error("UNAUTHENTICATED"));
      return { status: 200, body: { data: { token: "new-token", expiresAt: "2027-01-11T08:00:00.000Z" } } };
    });
    await openTab(tabs.settings(t));
    await press(t("Password & security", "كلمة المرور والأمان"));
    await press(t("Change password", "تغيير كلمة المرور"));
    await typeInto(t("Current password", "كلمة المرور الحالية"), "Test@1234");
    await typeInto(t("New password", "كلمة المرور الجديدة"), "Abcdefgh1234!");
    await typeInto(t("Confirm new password", "تأكيد كلمة المرور الجديدة"), "Abcdefgh1234!");
    await press(t("Save new password", "حفظ كلمة المرور"));
    expect(isAt.login(t)).toBe(false);
    expect(isAt.security(t)).toBe(true);
    // the account is still there (a refused old token must not wipe the session underneath the screen)
    await arrowBack(t);
    expect(hasText("Maya Al-Salem")).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBe("new-token");
    expect(mockSockets.open()).toHaveLength(1);
    expect(mockSockets.last()?.options.auth?.token).toBe("new-token");
    // a late refusal from the replaced socket is ignored too
    await act(async () => {
      old?.deliver("connect_error", new Error("UNAUTHENTICATED"));
    });
    expect(isAt.login(t)).toBe(false);
  });

  forLangs("U3", "with no notifications the list says so and no bell has a dot", async ({ lang, t }) => {
    await signedIn(lang, t);
    expect(dots()).toBe(0);
    await openAlerts(t);
    expect(isAt.alerts(t)).toBe(true);
    expect(hasText(t("No notifications yet", "لا توجد إشعارات بعد"))).toBe(true);
  });

  forLangs("U4", "a notification lights the dot, shows in the list in the language in use, and reading clears the dot", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("TOPUP_APPROVED", { amount: "20.00" });
    expect(dots()).toBeGreaterThan(0);
    await openAlerts(t);
    expect(hasText(topUp(t, "20.00"))).toBe(true);
    expect(hasText(t("New", "جديد"))).toBe(true);
    expect(dots()).toBeGreaterThan(0); // still marked while the list is open
    await arrowBack(t);
    expect(dots()).toBe(0);
    await openAlerts(t);
    expect(hasText(topUp(t, "20.00"))).toBe(true);
    expect(hasText(t("New", "جديد"))).toBe(false);
  });

  forLangs("U5a", "the newest notification comes first and a sender's own words are shown as sent", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("TOPUP_APPROVED", { amount: "5.00" });
    await pushNotification("CHAT_MESSAGE", { bookingId: 3, senderName: "Sam K.", preview: "I'll be at the north entrance." });
    await openAlerts(t);
    const texts = screen.getAllByText(/top-up|شحن|Sam K\./).map((node) => String(node.props.children));
    expect(texts[0]).toBe("Sam K.: I'll be at the north entrance.");
    expect(texts[1]).toBe(topUp(t, "5.00"));
  });

  it("U5b: at most 100 notifications are kept; the oldest drop off", async () => {
    const t = makeTr("en");
    await renderApp();
    await login(t);
    for (let i = 1; i <= 102; i++) await pushNotification("TOPUP_APPROVED", { amount: `${i}.00` });
    await openAlerts(t);
    expect(screen.queryAllByText(/^Your top-up of /)).toHaveLength(100);
    expect(hasText(topUp(t, "102.00"))).toBe(true);
    expect(hasText(topUp(t, "3.00"))).toBe(true);
    expect(hasText(topUp(t, "2.00"))).toBe(false);
  });

  it("U5c: a type this app version does not know still shows, as a generic notification", async () => {
    const t = makeTr("en");
    await renderApp();
    await login(t);
    await pushNotification("SOMETHING_NEW_FROM_A_NEWER_SERVER");
    await openAlerts(t);
    expect(hasText("New notification")).toBe(true);
  });

  forLangs("U5d", "a rejection reason code is shown as text in the language in use, with the admin's note", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("TOPUP_REJECTED", { reason: "AMOUNT_MISMATCH: The transfer was 4.00 JOD" });
    await pushNotification("DRIVER_REJECTED", { reason: "DOCUMENT_EXPIRED" });
    await pushNotification("TOPUP_REJECTED", { reason: "OTHER: Please send a clearer photo" });
    await pushNotification("ACCOUNT_SUSPENDED", { reason: "Repeated late cancellations" });
    await openAlerts(t);
    expect(hasText(t("Your top-up was rejected: The amount does not match: The transfer was 4.00 JOD", "تم رفض طلب الشحن: المبلغ غير مطابق: The transfer was 4.00 JOD"))).toBe(true);
    expect(hasText(t("Your driver application was rejected: A document has expired", "تم رفض طلبك لتصبح سائقًا: إحدى الوثائق منتهية الصلاحية"))).toBe(true);
    expect(hasText(t("Your top-up was rejected: Please send a clearer photo", "تم رفض طلب الشحن: Please send a clearer photo"))).toBe(true);
    expect(hasText(t("Your account was suspended: Repeated late cancellations", "تم إيقاف حسابك: Repeated late cancellations"))).toBe(true);
  });

  forLangs("U6a", "a wallet notification opens the Wallet", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("TOPUP_APPROVED", { amount: "20.00" });
    await openAlerts(t);
    await press(topUp(t, "20.00"));
    expect(isAt.wallet(t)).toBe(true);
  });

  forLangs("U6b", "a driver-application notification opens the application screen", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("DRIVER_APPROVED");
    await openAlerts(t);
    await press(t("Your driver application was approved", "تمت الموافقة على طلبك لتصبح سائقًا"));
    expect(isAt.driverApply(t)).toBe(true);
  });

  forLangs("U6c", "a notification whose screen is built in a later phase opens Home", async ({ lang, t }) => {
    await signedIn(lang, t);
    await pushNotification("TEST_NOTIFICATION");
    await openAlerts(t);
    await press(t("Test notification", "إشعار تجريبي"));
    expect(isAt.home(t)).toBe(true);
    expect(isAt.alerts(t)).toBe(false);
  });

  it("U7: the list belongs to the signed-in user", async () => {
    const t = makeTr("en");
    await renderApp();
    await login(t);
    await pushNotification("TOPUP_APPROVED", { amount: "7.00" });
    await openTab(tabs.settings(t)); // leave the home tab
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    mockApi.on("POST /auth/login", 200, { data: session({ id: 2, fullName: "Omar Nasser", phone: "+962791000002" }) });
    await login(t);
    expect(dots()).toBe(0);
    await openAlerts(t);
    expect(hasText("No notifications yet")).toBe(true);
    expect(hasText(topUp(t, "7.00"))).toBe(false);
  });

  forLangs("U8a", "a maintenance announcement is a banner on Home until it is dismissed", async ({ lang, t }) => {
    await signedIn(lang, t);
    const banner = t(
      "Planned maintenance on 2026-12-20 02:00 (Jordan time): Server upgrade",
      "صيانة مجدولة في 2026-12-20 02:00 (بتوقيت الأردن): Server upgrade",
    );
    expect(hasText(banner)).toBe(false);
    await pushNotification("MAINTENANCE", { when: "2026-12-20 02:00", message: "Server upgrade" });
    expect(hasText(banner)).toBe(true);
    await press(t("Dismiss", "إخفاء"));
    expect(hasText(banner)).toBe(false);
    await openAlerts(t);
    expect(hasText(banner)).toBe(true); // still listed in Notifications
  });

  it("U8b: the banner is on Driver home too", async () => {
    const t = makeTr("en");
    await renderApp();
    await signInAs(t, { lastMode: "driver" });
    expect(isAt.driverHome(t)).toBe(true);
    await pushNotification("MAINTENANCE", { when: "2026-12-20 02:00", message: "Server upgrade" });
    expect(hasText("Planned maintenance on 2026-12-20 02:00 (Jordan time): Server upgrade")).toBe(true);
    expect(dots()).toBeGreaterThan(0);
  });
});
