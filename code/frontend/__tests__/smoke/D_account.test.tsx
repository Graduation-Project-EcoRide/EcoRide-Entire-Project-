/**
 * Section D: Wallet, profile, support, security, settings.
 * Mirrors docs/SMOKE_TEST_CHECKLIST.md D1-D14.
 *
 * D11 pins "Change password" in Security (D3, F51): the user stays signed in with the new token, Save
 * returns to Security with the notice, and role and name survive (the chat draft is in section M). Before integration Phase 3 it was a preview.
 * More cases (Back, history, the Forgot flow from Login) are in section Q.
 */
import { describe, expect, jest } from "@jest/globals";
import { Linking } from "react-native";
import { screen } from "@testing-library/react-native";
import {
  arrowBack,
  fillTopUp,
  forLangs,
  hasText,
  isAt,
  login,
  makeTr as makeT,
  mockApi,
  mockLocation,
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


async function atHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
}

async function atSettings(lang: Lang, t: Tr) {
  await atHome(lang, t);
  await openTab(tabs.settings(t));
}

describe("D. Wallet, profile, support, security, settings", () => {
  forLangs("D1", "Request withdrawal opens the withdrawal form (section W has the rest of the wallet)", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Charge account", "شحن المحفظة"));
    await press(t("Request withdrawal", "طلب سحب"));
    expect(hasText(t("Request a withdrawal", "طلب سحب"))).toBe(true);
    expect(hasText(t("Send withdrawal request", "إرسال طلب السحب"))).toBe(true);
  });

  forLangs("D2", "an empty top-up form shows the amount notice and sends nothing", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Charge account", "شحن المحفظة"));
    await press(t("Send top-up request", "إرسال طلب الشحن"));
    expect(hasText(t("Enter an amount from 1.00 to 500.00 JOD, with at most 2 decimals.", "أدخل مبلغاً من 1.00 إلى 500.00 دينار، بحد أقصى خانتين عشريتين."))).toBe(true);
    expect(mockApi.calls("POST /wallet/topups")).toHaveLength(0);
  });

  forLangs("D3", "a complete top-up form is sent and shows the waiting notice", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Charge account", "شحن المحفظة"));
    await fillTopUp(t);
    await press(t("Send top-up request", "إرسال طلب الشحن"));
    expect(mockApi.calls("POST /wallet/topups")).toHaveLength(1);
    expect(hasText(t("Top-up request sent. It is waiting for review.", "تم إرسال طلب الشحن وهو بانتظار المراجعة."))).toBe(true);
  });

  forLangs("D4", "Settings profile card opens Personal information", async ({ lang, t }) => {
    await atSettings(lang, t);
    expect(hasText("MA")).toBe(true); // avatar initials (first two name parts)
    await press("Maya Al-Salem");
    expect(isAt.profile(t)).toBe(true);
    expect(hasText("MA")).toBe(true); // profile avatar
  });

  forLangs("D5", "a typed name is kept after leaving and reopening Profile, and not sent until Save", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press("Maya Al-Salem");
    await typeInto(t("Full name", "الاسم الكامل"), "Nora Draft");
    await arrowBack(t);
    await press("Maya Al-Salem");
    expect(valueOfLabel(t("Full name", "الاسم الكامل"))).toBe("Nora Draft");
    expect(mockApi.calls("PATCH /me")).toHaveLength(0);
  });

  forLangs("D6", "Save sends the new name and Settings shows it after going Back", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press("Maya Al-Salem");
    await typeInto(t("Full name", "الاسم الكامل"), "Nora Test");
    await press(t("Save", "حفظ"));
    expect(mockApi.calls("PATCH /me")[0]?.body).toEqual({ fullName: "Nora Test" });
    expect(hasText(t("Profile updated.", "تم تحديث الملف الشخصي."))).toBe(true);
    await arrowBack(t);
    expect(hasText("Nora Test")).toBe(true);
    expect(hasText("Maya Al-Salem")).toBe(false);
  });

  forLangs("D7", "a support request with no description is not sent", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.help(t));
    await typeInto(t("Describe the issue", "صف المشكلة"), "   ");
    await press(t("Send request", "إرسال الطلب"));
    expect(hasText(t("Describe the problem first.", "صف المشكلة أولاً."))).toBe(true);
    expect(mockApi.calls("POST /support/tickets")).toHaveLength(0);
  });

  forLangs("D8", "a support request in a category is sent and listed with its reference (section SF has the rest)", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.help(t));
    await pressRole("radio", t("A payment", "دفع"));
    expect(screen.getByRole("radio", { name: t("A payment", "دفع"), selected: true })).toBeTruthy();
    await typeInto(t("Describe the issue", "صف المشكلة"), "My top-up is missing");
    await press(t("Send request", "إرسال الطلب"));
    expect(mockApi.calls("POST /support/tickets")[0]?.body).toEqual({ category: "payment_issue", description: "My top-up is missing" });
    expect(hasText(t("Request #900 received. We will answer here.", "تم استلام الطلب رقم 900. سنرد هنا."))).toBe(true);
  });

  forLangs("D9", "Security offers Change password, Log out on all devices and Delete account, and no two-factor switch", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    expect(hasText(t("Change password", "تغيير كلمة المرور"))).toBe(true);
    expect(hasText(t("Log out on all devices", "تسجيل الخروج على جميع الأجهزة"))).toBe(true);
    expect(hasText(t("Delete account", "حذف الحساب"))).toBe(true);
    expect(hasText(t("Two-factor authentication", "المصادقة الثنائية"))).toBe(false);
    expect(hasText(t("Active sessions", "الجلسات النشطة"))).toBe(false);
  });

  forLangs("D10", "Log out on all devices asks first, then ends the sessions on the server and here", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    await press(t("Log out on all devices", "تسجيل الخروج على جميع الأجهزة"));
    expect(hasText(t("Log out on all devices?", "تسجيل الخروج على جميع الأجهزة؟"))).toBe(true);
    expect(mockApi.calls("POST /auth/logout-all")).toHaveLength(0);
    await press(t("Cancel", "إلغاء"));
    expect(hasText(t("Log out on all devices?", "تسجيل الخروج على جميع الأجهزة؟"))).toBe(false);
    await press(t("Log out on all devices", "تسجيل الخروج على جميع الأجهزة"));
    await press(t("Log out everywhere", "تسجيل الخروج من الجميع"));
    expect(mockApi.calls("POST /auth/logout-all")).toHaveLength(1);
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("You were logged out on all devices.", "تم تسجيل خروجك على جميع الأجهزة."))).toBe(true);
  });

  forLangs("D11", "Change password from Security keeps the session (new token); role and name survive", async ({ lang, t }) => {
    await atSettings(lang, t);

    // Build up session state: save a new name and switch to driver.
    await press("Maya Al-Salem");
    await typeInto(t("Full name", "الاسم الكامل"), "Nora Test");
    await press(t("Save", "حفظ"));
    await arrowBack(t);
    await press(rows.switchRole(t));
    expect(isAt.driverHome(t)).toBe(true); // role is now driver

    await openTab(tabs.settings(t));
    await press(rows.security(t));
    await press(t("Change password", "تغيير كلمة المرور"));
    expect(isAt.changePassword(t)).toBe(true);
    await typeInto(t("Current password", "كلمة المرور الحالية"), "Test@1234");
    await typeInto(t("New password", "كلمة المرور الجديدة"), "Abcdefgh1234!");
    await typeInto(t("Confirm new password", "تأكيد كلمة المرور الجديدة"), "Abcdefgh1234!");
    await press(t("Save new password", "حفظ كلمة المرور"));
    expect(mockApi.calls("POST /me/password")[0]?.body).toEqual({ currentPassword: "Test@1234", newPassword: "Abcdefgh1234!" });

    // Back on Security with the notice, still signed in: no Login screen.
    expect(isAt.security(t)).toBe(true);
    expect(isAt.login(t)).toBe(false);
    expect(hasText(t("Password changed. Your other devices were logged out.", "تم تغيير كلمة المرور. تم تسجيل خروج أجهزتك الأخرى."))).toBe(true);

    // Nothing was lost; Back on Security goes to Settings.
    await arrowBack(t);
    expect(isAt.settings(t)).toBe(true);
    expect(hasText("Nora Test")).toBe(true); // NAME survives
    expect(screen.getByRole("tab", { name: tabs.messages(t) })).toBeTruthy(); // ROLE survives: driver tab bar
  });

  forLangs("D12", "Language row flips the language and stays on Settings", async ({ lang, t }) => {
    await atSettings(lang, t);
    expect(hasText(t("English · LTR", "العربية · RTL"))).toBe(true);
    await press(rows.language(t));
    expect(hasText(t("العربية · RTL", "English · LTR"))).toBe(true);
    expect(isAt.settings(makeT(lang === "en" ? "ar" : "en"))).toBe(true);
  });

  forLangs("D13", "Location services shows the real permission and asks or opens the phone settings", async ({ lang, t }) => {
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    openSettings.mockClear();
    await atSettings(lang, t);
    // never asked: the row says so and a press asks
    expect(hasText(t("Not asked yet · tap to allow", "لم يُطلب بعد · اضغط للسماح"))).toBe(true);
    await press(rows.location(t));
    expect(mockLocation.asked()).toBe(1);
    expect(hasText(t("Allowed · tap to change in the phone settings", "مسموح · اضغط للتغيير من إعدادات الهاتف"))).toBe(true);
    // allowed: a press opens the phone's own settings
    await press(rows.location(t));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(mockLocation.asked()).toBe(1);
  });

  forLangs("D13b", "a refused permission is shown as blocked", async ({ lang, t }) => {
    mockLocation.set({ permission: "denied" });
    await atSettings(lang, t);
    expect(hasText(t("Blocked · tap to open the phone settings", "محظور · اضغط لفتح إعدادات الهاتف"))).toBe(true);
  });

  forLangs("D14", "Settings rows open the right screens", async ({ lang, t }) => {
    await atSettings(lang, t);
    const cases: [string, (t: Tr) => boolean][] = [
      [rows.wallet(t), isAt.wallet],
      [rows.history(t), isAt.history],
      [rows.notifications(t), isAt.alerts],
      [rows.security(t), isAt.security],
      [rows.help(t), isAt.support],
    ];
    for (const [row, check] of cases) {
      await press(row);
      expect(check(t)).toBe(true);
      await arrowBack(t);
      expect(isAt.settings(t)).toBe(true);
    }
  });

});
