/**
 * Section V: the account against the backend (integration Phase 3). The server is the mock route table.
 *
 * V1  the role switch: only for an approved (or suspended) driver, and the backend decides
 * V2  profile photo: pick, send, show, remove; refused files never leave the phone
 * V3  profile: save the name, ratings
 * V4  change phone number: new number + password, code, new session
 * V5  delete account: password, code, refusals that point to the wallet
 * V6  the profile photo is loaded with the Authorization header
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, screen } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { apiError, approvedDriver, user } from "../apiFixtures";
import {
  advance,
  forLangs,
  hasText,
  isAt,
  login,
  makeTr,
  mockApi,
  mockImagePicker,
  mockSockets,
  openTab,
  press,
  pressLast,
  rows,
  signInAs,
  startApp,
  tabs,
  typeInto,
  type Lang,
  type Tr,
} from "../helpers";

async function atSettings(lang: Lang, t: Tr, overrides?: Parameters<typeof user>[0]) {
  await startApp(lang);
  if (overrides) await signInAs(t, overrides);
  else await login(t);
  await openTab(tabs.settings(t));
}

async function atProfile(lang: Lang, t: Tr, overrides?: Parameters<typeof user>[0]) {
  await atSettings(lang, t, overrides);
  await press("Maya Al-Salem");
}

const save = (t: Tr) => t("Save", "حفظ");
const changePhoneButton = (t: Tr) => t("Change phone number", "تغيير رقم الهاتف");
const code = (t: Tr) => t("Verification code", "رمز التحقق");

/** The fields the app appended to a multipart request body. */
const formParts = (body: unknown): [string, { uri: string; type: string; name: string }][] =>
  (body as { _parts: [string, { uri: string; type: string; name: string }][] })._parts;

describe("V. Account", () => {
  // ---- V1 role ---------------------------------------------------------------
  forLangs("V1a", "an approved driver switches role through the backend and the mode is saved", async ({ lang, t }) => {
    await atSettings(lang, t);
    expect(hasText(t("Passenger", "راكب"))).toBe(true);
    await press(rows.switchRole(t));
    expect(mockApi.calls("PATCH /me/mode")[0]?.body).toEqual({ mode: "driver" });
    expect(isAt.driverHome(t)).toBe(true);
    await openTab(tabs.settings(t));
    expect(hasText(t("Driver", "سائق"))).toBe(true);
    await press(rows.switchRole(t));
    expect(mockApi.calls("PATCH /me/mode")[1]?.body).toEqual({ mode: "passenger" });
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("V1b", "the role row is hidden without a driver profile and while an application is pending", async ({ lang, t }) => {
    await atSettings(lang, t, { driver: null });
    expect(hasText(rows.switchRole(t))).toBe(false);
    expect(hasText(rows.applyToDrive(t))).toBe(true);
  });

  forLangs("V1c", "a pending application has no role switch; a suspended driver does", async ({ lang, t }) => {
    await atSettings(lang, t, { driver: { ...approvedDriver(), status: "pending" } });
    expect(hasText(rows.switchRole(t))).toBe(false);
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    await signInAs(t, { driver: { ...approvedDriver(), status: "suspended" } });
    await openTab(tabs.settings(t));
    expect(hasText(rows.switchRole(t))).toBe(true);
  });

  forLangs("V1d", "a switch the backend refuses opens Become a driver with its message", async ({ lang, t }) => {
    await atSettings(lang, t);
    mockApi.on("PATCH /me/mode", 403, apiError("DRIVER_NOT_APPROVED"));
    await press(rows.switchRole(t));
    expect(isAt.driverApply(t)).toBe(true);
    expect(hasText(t("Your driver application is not approved yet.", "لم تتم الموافقة على طلبك لتصبح سائقاً بعد."))).toBe(true);
  });

  // ---- V2 photo --------------------------------------------------------------
  forLangs("V2a", "picking a photo sends it as a file and shows Remove", async ({ lang, t }) => {
    await atProfile(lang, t);
    expect(hasText(t("Add", "إضافة"))).toBe(true);
    mockImagePicker.willPick({ uri: "file:///photos/me.png", mimeType: "image/png", fileSize: 120_000 });
    await press(t("Add", "إضافة"));
    const sent = formParts(mockApi.calls("PUT /me/photo")[0]?.body);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.[0]).toBe("photo");
    expect(sent[0]?.[1]).toMatchObject({ uri: "file:///photos/me.png", type: "image/png" });
    expect(hasText(t("Profile photo updated.", "تم تحديث الصورة الشخصية."))).toBe(true);
    expect(hasText(t("Remove", "إزالة"))).toBe(true);
    expect(hasText(t("Change", "تغيير"))).toBe(true);
  });

  forLangs("V2b", "Remove deletes the photo on the server", async ({ lang, t }) => {
    await atProfile(lang, t);
    mockImagePicker.willPick({ uri: "file:///photos/me.jpg", mimeType: "image/jpeg", fileSize: 1000 });
    await press(t("Add", "إضافة"));
    await press(t("Remove", "إزالة"));
    expect(mockApi.calls("DELETE /me/photo")).toHaveLength(1);
    expect(hasText(t("Profile photo removed.", "تمت إزالة الصورة الشخصية."))).toBe(true);
    expect(hasText(t("Add", "إضافة"))).toBe(true);
  });

  forLangs("V2c", "a cancelled pick, a GIF and a file over 5 MB are not sent", async ({ lang, t }) => {
    await atProfile(lang, t);
    mockImagePicker.willCancel();
    await press(t("Add", "إضافة"));
    expect(mockApi.calls("PUT /me/photo")).toHaveLength(0);
    mockImagePicker.willPick({ uri: "file:///a.gif", mimeType: "image/gif", fileSize: 1000 });
    await press(t("Add", "إضافة"));
    expect(hasText(t("This file type is not supported. Use a JPEG or PNG image.", "نوع الملف غير مدعوم. استخدم صورة JPEG أو PNG."))).toBe(true);
    mockImagePicker.willPick({ uri: "file:///big.jpg", mimeType: "image/jpeg", fileSize: 6 * 1024 * 1024 });
    await press(t("Add", "إضافة"));
    expect(hasText(t("The file is too large (5 MB at most).", "حجم الملف كبير جداً (الحد الأقصى 5 ميغابايت)."))).toBe(true);
    expect(mockApi.calls("PUT /me/photo")).toHaveLength(0);
    expect(mockImagePicker.opened()).toBe(3);
  });

  forLangs("V2d", "a photo the server refuses shows its message", async ({ lang, t }) => {
    await atProfile(lang, t);
    mockApi.on("PUT /me/photo", 413, apiError("FILE_TOO_LARGE"));
    mockImagePicker.willPick({ uri: "file:///p.jpg", mimeType: "image/jpeg", fileSize: 1000 });
    await press(t("Add", "إضافة"));
    expect(hasText(t("The file is too large (5 MB at most).", "حجم الملف كبير جداً (الحد الأقصى 5 ميغابايت)."))).toBe(true);
    expect(hasText(t("Add", "إضافة"))).toBe(true);
  });

  // ---- V3 profile ------------------------------------------------------------
  forLangs("V3a", "Save is off until the name is changed and valid (2 to 100 characters)", async ({ lang, t }) => {
    await atProfile(lang, t);
    const disabled = () => screen.getByRole("button", { name: save(t) }).props.accessibilityState?.disabled === true;
    expect(disabled()).toBe(true); // unchanged
    await typeInto(t("Full name", "الاسم الكامل"), "N");
    expect(disabled()).toBe(true); // too short
    await typeInto(t("Full name", "الاسم الكامل"), "Maya Al-Salem  ");
    expect(disabled()).toBe(true); // the same name once trimmed
    await typeInto(t("Full name", "الاسم الكامل"), "Nora");
    expect(disabled()).toBe(false);
  });

  forLangs("V3b", "ratings: the average and the count, or 'No ratings yet'; a driver also sees the driver rating", async ({ lang, t }) => {
    await atProfile(lang, t);
    expect(hasText(t("★ 4.8 · 12 ratings", "★ 4.8 · 12 تقييم"))).toBe(true);
    expect(hasText(t("As a driver", "كسائق"))).toBe(true);
    expect(hasText(t("No ratings yet", "لا توجد تقييمات بعد"))).toBe(true);
  });

  forLangs("V3b2", "one rating is \"1 rating\"", async ({ lang, t }) => {
    await atProfile(lang, t, { rating: { asDriver: { average: null, count: 0 }, asPassenger: { average: 5, count: 1 } } });
    expect(hasText(t("★ 5.0 · 1 rating", "★ 5.0 · 1 تقييم"))).toBe(true);
  });

  forLangs("V3c", "a passenger without a driver profile sees only the passenger rating", async ({ lang, t }) => {
    await atProfile(lang, t, { driver: null });
    expect(hasText(t("As a driver", "كسائق"))).toBe(false);
  });

  forLangs("V3d", "the e-mail field and the demo photo note are gone", async ({ lang, t }) => {
    await atProfile(lang, t);
    expect(hasText(t("Email (optional)", "البريد الإلكتروني (اختياري)"))).toBe(false);
    expect(hasText(t("Photo upload is not connected.", "رفع الصور غير متصل."))).toBe(false);
  });

  // ---- V4 phone --------------------------------------------------------------
  forLangs("V4a", "new number and password send a code to the new number; the code confirms it and the session is replaced", async ({ lang, t }) => {
    await atProfile(lang, t);
    await press(changePhoneButton(t));
    expect(isAt.changePhone(t)).toBe(true);
    await typeInto(t("New phone number", "رقم الهاتف الجديد"), "0791112222");
    await typeInto(t("Password", "كلمة المرور"), "Test@1234");
    await press(t("Send code", "إرسال الرمز"));
    expect(mockApi.calls("POST /me/phone/otp")[0]?.body).toEqual({ newPhone: "+962791112222", password: "Test@1234" });
    expect(hasText(t("We sent a 5-digit code to +962791112222.", "أرسلنا رمزاً من 5 أرقام إلى +962791112222."))).toBe(true);
    await typeInto(code(t), "12345");
    await press(t("Confirm new number", "تأكيد الرقم الجديد"));
    expect(mockApi.calls("POST /me/phone")[0]?.body).toEqual({ newPhone: "+962791112222", code: "12345" });
    // back on Profile with the new number; the new token is stored
    expect(isAt.profile(t)).toBe(true);
    expect(hasText("+962791112222")).toBe(true);
    expect(hasText(t("Phone number changed. Your other devices were logged out.", "تم تغيير رقم الهاتف. تم تسجيل خروج أجهزتك الأخرى."))).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBe("phone-token");
    expect(mockSockets.last()?.options.auth?.token).toBe("phone-token");
  });

  forLangs("V4b", "an invalid number or an empty password is refused before anything is sent", async ({ lang, t }) => {
    await atProfile(lang, t);
    await press(changePhoneButton(t));
    await typeInto(t("New phone number", "رقم الهاتف الجديد"), "1234567");
    await typeInto(t("Password", "كلمة المرور"), "Test@1234");
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("Enter the new Jordanian mobile number and your password.", "أدخل رقم الهاتف الأردني الجديد وكلمة المرور."))).toBe(true);
    expect(mockApi.calls("POST /me/phone/otp")).toHaveLength(0);
  });

  forLangs("V4c", "the server's refusals are shown: wrong password, number already taken, same number", async ({ lang, t }) => {
    await atProfile(lang, t);
    await press(changePhoneButton(t));
    await typeInto(t("New phone number", "رقم الهاتف الجديد"), "0791112222");
    await typeInto(t("Password", "كلمة المرور"), "bad");
    mockApi.on("POST /me/phone/otp", 422, apiError("INVALID_PASSWORD"));
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("The password is wrong.", "كلمة المرور غير صحيحة."))).toBe(true);
    mockApi.on("POST /me/phone/otp", 409, apiError("PHONE_ALREADY_REGISTERED"));
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("This phone number is already registered. Log in instead.", "رقم الهاتف مسجّل مسبقاً. سجّل الدخول بدلاً من ذلك."))).toBe(true);
    mockApi.on("POST /me/phone/otp", 422, apiError("SAME_PHONE"));
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("This is already your phone number.", "هذا هو رقم هاتفك الحالي."))).toBe(true);
    expect(isAt.changePhone(t)).toBe(true);
  });

  describe("resend (fake timers)", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    forLangs("V4d", "a wrong code stays on the code step; resend appears after the wait and asks for a new code", async ({ lang, t }) => {
      await atProfile(lang, t);
      await press(changePhoneButton(t));
      await typeInto(t("New phone number", "رقم الهاتف الجديد"), "0791112222");
      await typeInto(t("Password", "كلمة المرور"), "Test@1234");
      await press(t("Send code", "إرسال الرمز"));
      await typeInto(code(t), "12");
      await press(t("Confirm new number", "تأكيد الرقم الجديد"));
      expect(hasText(t("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."))).toBe(true);
      mockApi.on("POST /me/phone", 422, apiError("OTP_INVALID_OR_EXPIRED"));
      await typeInto(code(t), "12345");
      await press(t("Confirm new number", "تأكيد الرقم الجديد"));
      expect(hasText(t("The code is wrong or has expired.", "الرمز غير صحيح أو انتهت صلاحيته."))).toBe(true);
      expect(hasText(t("Resend available in 60s", "إعادة الإرسال بعد 60 ث"))).toBe(true);
      await advance(60_000);
      await press(t("Resend code", "إعادة إرسال الرمز"));
      expect(mockApi.calls("POST /me/phone/otp")).toHaveLength(2);
    });
  });

  // ---- V5 delete -------------------------------------------------------------
  forLangs("V5a", "password, then the code, deletes the account: back to Login, session forgotten", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    await press(t("Delete account", "حذف الحساب"));
    expect(isAt.deleteAccount(t)).toBe(true);
    await typeInto(t("Password", "كلمة المرور"), "Test@1234");
    await press(t("Send code", "إرسال الرمز"));
    expect(mockApi.calls("POST /me/deletion/otp")[0]?.body).toEqual({ password: "Test@1234" });
    await typeInto(code(t), "54321");
    await press(t("Delete my account", "حذف حسابي"));
    expect(mockApi.calls("DELETE /me")[0]?.body).toEqual({ code: "54321" });
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your account was deleted.", "تم حذف حسابك."))).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBeNull();
    expect(mockSockets.open()).toHaveLength(0);
  });

  forLangs("V5b", "money in the wallet blocks deletion and offers the Wallet", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    await press(t("Delete account", "حذف الحساب"));
    mockApi.on("POST /me/deletion/otp", 409, apiError("WALLET_NOT_EMPTY"));
    await typeInto(t("Password", "كلمة المرور"), "Test@1234");
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("There is money in your wallet. Withdraw it first.", "يوجد رصيد في محفظتك. اسحبه أولاً."))).toBe(true);
    await press(t("Open wallet", "فتح المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
  });

  forLangs("V5c", "active bookings block deletion at the last step; no wallet button", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    await press(t("Delete account", "حذف الحساب"));
    await typeInto(t("Password", "كلمة المرور"), "Test@1234");
    await press(t("Send code", "إرسال الرمز"));
    mockApi.on("DELETE /me", 409, apiError("ACCOUNT_HAS_ACTIVE_ITEMS"));
    await typeInto(code(t), "54321");
    await press(t("Delete my account", "حذف حسابي"));
    expect(hasText(t("You still have active bookings or rides. Finish or cancel them first.", "لديك حجوزات أو رحلات نشطة. أنهِها أو ألغِها أولاً."))).toBe(true);
    expect(hasText(t("Open wallet", "فتح المحفظة"))).toBe(false);
    expect(isAt.deleteAccount(t)).toBe(true);
  });

  forLangs("V5d", "a wrong password stays on the first step", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.security(t));
    await press(t("Delete account", "حذف الحساب"));
    mockApi.on("POST /me/deletion/otp", 422, apiError("INVALID_PASSWORD"));
    await typeInto(t("Password", "كلمة المرور"), "nope");
    await press(t("Send code", "إرسال الرمز"));
    expect(hasText(t("The password is wrong.", "كلمة المرور غير صحيحة."))).toBe(true);
    expect(hasText(t("Delete my account", "حذف حسابي"))).toBe(false);
  });

  // ---- V6 photo header -------------------------------------------------------
  it("V6a: a user with a photo is shown with it, loaded with the Authorization header", async () => {
    const t = makeTr("en");
    await startApp("en");
    await signInAs(t, { photoUrl: "/api/v1/users/1/photo" });
    await openTab(tabs.settings(t));
    const image = screen.getAllByTestId("user-photo")[0];
    expect(image?.props.source).toEqual([{ uri: "http://api.test/api/v1/users/1/photo?v=0", headers: { Authorization: "Bearer test-token" } }]);
  });

  it("V6b: a user without a photo is shown with initials", async () => {
    const t = makeTr("en");
    await startApp("en");
    await login(t);
    await openTab(tabs.settings(t));
    expect(screen.queryAllByTestId("user-photo")).toHaveLength(0);
    expect(hasText("MA")).toBe(true);
  });

  it("V6c: a photo that cannot be loaded falls back to initials", async () => {
    const t = makeTr("en");
    await startApp("en");
    await signInAs(t, { photoUrl: "/api/v1/users/1/photo" });
    await openTab(tabs.settings(t));
    const image = screen.getAllByTestId("user-photo")[0];
    await act(async () => {
      image?.props.onError?.({ nativeEvent: { error: "load failed" } });
    });
    expect(screen.queryAllByTestId("user-photo")).toHaveLength(0);
    expect(hasText("MA")).toBe(true);
  });

  forLangs("V7", "the Notifications row on Settings and the profile card come from the account", async ({ lang, t }) => {
    await atSettings(lang, t);
    expect(hasText("+962790000000")).toBe(true);
    expect(hasText(t("Updates about your rides and wallet", "تحديثات عن رحلاتك ومحفظتك"))).toBe(true);
  });
});

