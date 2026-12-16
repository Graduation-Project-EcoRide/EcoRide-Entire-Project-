/**
 * Section K: input-validation boundaries (automated only).
 *
 * They pin the exact behavior of every input rule at its boundary. Since integration Phase 1 the sign-in rules
 * are the backend's (docs/INTEGRATION_ROADMAP.md, D1 and D2): a Jordanian mobile in any accepted form, a login
 * password of 1-72 characters, a new password of 8-64 characters with a letter and a digit, a name of 2-100
 * characters. A value the app accepts is sent to the (mock) backend; one it rejects is never sent.
 * Messages are asserted in English and Arabic. They drive the UI only.
 */
import { afterEach, beforeEach, describe, expect, jest } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { place } from "../apiFixtures";
import {
  advance,
  choosePlace,
  forLangs,
  hasText,
  isAt,
  login,
  mockApi,
  openTab,
  press,
  pressLast,
  pressRole,
  rows,
  startApp,
  tabs,
  typeInto,
  typeIntoPlaceholder,
  valueOfLabel,
  type Lang,
  type Tr,
  PHONE_PLACEHOLDER,
  SIGNUP_PASSWORD,
} from "../helpers";

// ---- messages (exactly as the app shows them) ------------------------------
const M = {
  loginBad: (t: Tr) => t("Enter your Jordanian mobile number and your password.", "أدخل رقم هاتفك الأردني وكلمة المرور."),
  signupBad: (t: Tr) =>
    t(
      "Enter your name, a Jordanian mobile number, and a password of 8 to 64 characters with at least one letter and one digit.",
      "أدخل اسمك ورقم هاتف أردني وكلمة مرور من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل.",
    ),
  phoneBad: (t: Tr) => t("Enter a valid Jordanian mobile number.", "أدخل رقم هاتف أردني صحيحاً."),
  otpFormat: (t: Tr) => t("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."),
  otpExpired: (t: Tr) => t("This code has expired. Ask for a new code.", "انتهت صلاحية الرمز. اطلب رمزاً جديداً."),
  resetBad: (t: Tr) =>
    t(
      "Use 8 to 64 characters with at least one letter and one digit, and make both fields match.",
      "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل، وتأكد من تطابق الحقلين.",
    ),
  searchBad: (t: Tr) => t("Choose both pick-up and drop-off locations first.", "اختر موقعي الانطلاق والوجهة أولاً."),
  topUpBad: (t: Tr) =>
    t("Enter an amount and preview the evidence control first.", "أدخل المبلغ وعاين إرفاق الإثبات أولاً."),
  amountBad: (t: Tr) => t("Enter a valid amount.", "أدخل مبلغاً صحيحاً."),
};

const code = (t: Tr, v: string) => typeInto(t("Verification code", "رمز التحقق"), v);

async function tryLogin(t: Tr, phone: string, password: string) {
  await typeIntoPlaceholder(PHONE_PLACEHOLDER, phone);
  await typeIntoPlaceholder("••••••••", password);
  await press(t("Login", "تسجيل الدخول"));
}

async function trySignup(t: Tr, name: string, phone: string, password: string) {
  await press(t("Sign up", "إنشاء حساب"));
  await typeInto(t("Full name", "الاسم الكامل"), name);
  await typeInto(t("Phone number", "رقم الهاتف"), phone);
  await typeInto(t("Password", "كلمة المرور"), password);
  await press(t("Continue", "متابعة"));
}

const onOtp = (t: Tr) => hasText(t("Verify your phone", "تحقق من هاتفك"));

async function toNewPasswordStep(t: Tr) {
  await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
  await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
  await press(t("Continue", "متابعة"));
  await code(t, "12345");
  await press(t("Verify", "تحقق"));
}

async function tryReset(t: Tr, pw: string, confirm: string) {
  await toNewPasswordStep(t);
  await typeInto(t("New password", "كلمة المرور الجديدة"), pw);
  await typeInto(t("Confirm new password", "تأكيد كلمة المرور الجديدة"), confirm);
  await press(t("Save new password", "حفظ كلمة المرور"));
}

async function atHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
}

describe("K. Validation boundaries (characterization)", () => {
  // ---- login ---------------------------------------------------------------
  const badPhones: [string, string][] = [
    ["K1a1", "0780000"], // too short
    ["K1a2", "0760000000"], // 76 is not a mobile prefix
    ["K1a3", "0790000000123"], // too long
    ["K1a4", "1234567"], // the old 7-character rule
  ];
  for (const [id, phone] of badPhones) {
    forLangs(id, `login: '${phone}' is not a Jordanian mobile and is rejected`, async ({ lang, t }) => {
      await startApp(lang);
      await tryLogin(t, phone, "abc123");
      expect(hasText(M.loginBad(t))).toBe(true);
      expect(mockApi.calls("POST /auth/login")).toHaveLength(0);
    });
  }

  forLangs("K1b", "login: every accepted phone form is sent as +9627...", async ({ lang, t }) => {
    await startApp(lang);
    for (const form of ["0770000000", "962780000000", "00962790000000", "+962 79-000 0000"]) {
      await tryLogin(t, form, "abc123");
      const last = mockApi.calls("POST /auth/login").at(-1)?.body as { phone: string };
      expect(last.phone).toMatch(/^\+9627[789]\d{7}$/);
      // back to Login for the next form
      mockApi.reset();
      await openTab(tabs.settings(t));
      await press(t("Log out", "تسجيل الخروج"));
      await pressLast(t("Log out", "تسجيل الخروج"));
    }
  });

  forLangs("K1c", "login: an empty password is rejected; one character is sent (the server decides)", async ({ lang, t }) => {
    await startApp(lang);
    await tryLogin(t, "0790000000", "");
    expect(hasText(M.loginBad(t))).toBe(true);
    await typeIntoPlaceholder("••••••••", "a");
    await press(t("Login", "تسجيل الدخول"));
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("K1d", "login: a password of 73 characters is rejected, 72 is sent", async ({ lang, t }) => {
    await startApp(lang);
    await tryLogin(t, "0790000000", "a".repeat(73));
    expect(hasText(M.loginBad(t))).toBe(true);
    await typeIntoPlaceholder("••••••••", "a".repeat(72));
    await press(t("Login", "تسجيل الدخول"));
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("K1e", "login: a phone of only spaces is rejected; a password of spaces is sent as typed", async ({ lang, t }) => {
    await startApp(lang);
    await tryLogin(t, "         ", "abc123");
    expect(hasText(M.loginBad(t))).toBe(true);
    await tryLogin(t, "0790000000", "      ");
    expect(mockApi.calls("POST /auth/login")[0]?.body).toEqual({ phone: "+962790000000", password: "      " });
  });

  // ---- signup --------------------------------------------------------------
  forLangs("K2a", "signup: the name is trimmed; 1 character rejected, 2 accepted", async ({ lang, t }) => {
    await startApp(lang);
    await trySignup(t, " L ", "0791112222", SIGNUP_PASSWORD);
    expect(hasText(M.signupBad(t))).toBe(true);
    expect(onOtp(t)).toBe(false);
    await typeInto(t("Full name", "الاسم الكامل"), " Li ");
    await press(t("Continue", "متابعة"));
    expect(onOtp(t)).toBe(true);
    expect((mockApi.calls("POST /auth/register")[0]?.body as { fullName: string }).fullName).toBe("Li");
  });

  forLangs("K2b", "signup: a name of 101 characters is rejected, 100 accepted", async ({ lang, t }) => {
    await startApp(lang);
    await trySignup(t, "L".repeat(101), "0791112222", SIGNUP_PASSWORD);
    expect(hasText(M.signupBad(t))).toBe(true);
    await typeInto(t("Full name", "الاسم الكامل"), "L".repeat(100));
    await press(t("Continue", "متابعة"));
    expect(onOtp(t)).toBe(true);
  });

  forLangs("K2c", "signup: a phone that is not a Jordanian mobile is rejected", async ({ lang, t }) => {
    await startApp(lang);
    await trySignup(t, "Lina", "123456", SIGNUP_PASSWORD);
    expect(hasText(M.signupBad(t))).toBe(true);
    expect(onOtp(t)).toBe(false);
  });

  // A NEW password at sign-up follows the backend's rule, the same as the reset flow (D1).
  const newPasswordRejects: [string, string][] = [
    ["7 characters (one short of the minimum)", "abcdef1"],
    ["no digit", "abcdefgh"],
    ["no letter", "12345678"],
    ["65 characters (one over the maximum)", "a1" + "b".repeat(63)],
  ];
  newPasswordRejects.forEach(([why, pw], i) => {
    forLangs(`K2d${i + 1}`, `signup: password with ${why} is rejected`, async ({ lang, t }) => {
      await startApp(lang);
      await trySignup(t, "Lina", "0791112222", pw);
      expect(hasText(M.signupBad(t))).toBe(true);
      expect(onOtp(t)).toBe(false);
    });
  });

  const newPasswordAccepts: [string, string][] = [
    ["exactly 8 characters, lowercase and a digit", "abcdefg1"],
    ["exactly 64 characters", "a1" + "b".repeat(62)],
    ["no uppercase and no symbol (not required)", "password123"],
  ];
  newPasswordAccepts.forEach(([why, pw], i) => {
    forLangs(`K2e${i + 1}`, `signup: password with ${why} is accepted`, async ({ lang, t }) => {
      await startApp(lang);
      await trySignup(t, "Lina", "0791112222", pw);
      expect(onOtp(t)).toBe(true);
    });
  });

  // ---- forgot: phone step --------------------------------------------------
  forLangs("K3", "forgot: a phone that is not a Jordanian mobile is rejected, a valid one is sent", async ({ lang, t }) => {
    await startApp(lang);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    await typeInto(t("Phone number", "رقم الهاتف"), "1234567");
    await press(t("Continue", "متابعة"));
    expect(hasText(M.phoneBad(t))).toBe(true);
    expect(onOtp(t)).toBe(false);
    await typeInto(t("Phone number", "رقم الهاتف"), "0791234567");
    await press(t("Continue", "متابعة"));
    expect(onOtp(t)).toBe(true);
    expect(mockApi.calls("POST /auth/password/forgot")[0]?.body).toEqual({ phone: "+962791234567" });
  });

  // ---- OTP -----------------------------------------------------------------
  forLangs("K4a", "otp: 4 digits rejected with the format message, 5 digits accepted", async ({ lang, t }) => {
    await startApp(lang);
    await trySignup(t, "Lina", "0791112222", SIGNUP_PASSWORD);
    await code(t, "1234");
    await press(t("Verify", "تحقق"));
    expect(hasText(M.otpFormat(t))).toBe(true);
    expect(onOtp(t)).toBe(true);
    await code(t, "12345");
    await press(t("Verify", "تحقق"));
    expect(isAt.home(t)).toBe(true);
  });

  forLangs("K4b", "otp: the field keeps at most 5 digits (maxLength 5, extra digits dropped)", async ({ lang, t }) => {
    await startApp(lang);
    await trySignup(t, "Lina", "0791112222", SIGNUP_PASSWORD);
    await code(t, "1234567");
    expect(valueOfLabel(t("Verification code", "رمز التحقق"))).toBe("12345");
    expect(screen.getByLabelText(t("Verification code", "رمز التحقق")).props.maxLength).toBe(5);
  });

  describe("OTP expiry order (fake timers)", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    forLangs("K4c", "otp: when expired, the 'expired' message wins over a bad format", async ({ lang, t }) => {
      await startApp(lang);
      await trySignup(t, "Lina", "0791112222", SIGNUP_PASSWORD);
      await advance(300_000);
      await code(t, "123"); // would also fail the format check
      await press(t("Verify", "تحقق"));
      expect(hasText(M.otpExpired(t))).toBe(true);
      expect(hasText(M.otpFormat(t))).toBe(false);
    });
  });

  // ---- reset password ------------------------------------------------------
  newPasswordRejects.forEach(([why, pw], i) => {
    forLangs(`K5${String.fromCharCode(97 + i)}`, `reset: password with ${why} is rejected`, async ({ lang, t }) => {
      await startApp(lang);
      await tryReset(t, pw, pw);
      expect(hasText(M.resetBad(t))).toBe(true);
      expect(hasText(t("Set a new password", "أنشئ كلمة مرور جديدة"))).toBe(true);
      expect(mockApi.calls("POST /auth/password/reset")).toHaveLength(0);
    });
  });

  forLangs("K5f", "reset: valid password with a mismatched confirmation is rejected", async ({ lang, t }) => {
    await startApp(lang);
    await tryReset(t, "Abcdefgh1234!", "Abcdefgh1234?");
    expect(hasText(M.resetBad(t))).toBe(true);
    expect(isAt.login(t)).toBe(false);
  });

  forLangs("K5g", "reset: exactly 8 characters with a letter and a digit is accepted", async ({ lang, t }) => {
    await startApp(lang);
    await tryReset(t, "abcdefg1", "abcdefg1");
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your password was changed. Log in with the new password.", "تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة."))).toBe(true);
  });

  // ---- support -------------------------------------------------------------
  forLangs("K6", "support: 1 to 5000 characters after trimming; spaces only are rejected; more than 5000 cannot be typed", async ({ lang, t }) => {
    await atHome(lang, t);
    await openTab(tabs.settings(t));
    await press(rows.help(t));
    const label = t("Describe the issue", "صف المشكلة");
    const send = t("Send request", "إرسال الطلب");
    await typeInto(label, "        ");
    await press(send);
    expect(hasText(t("Describe the problem first.", "صف المشكلة أولاً."))).toBe(true);
    await typeInto(label, "x".repeat(6000));
    expect(valueOfLabel(label)).toHaveLength(5000);
    await typeInto(label, "1");
    await press(send);
    expect(mockApi.calls("POST /support/tickets")[0]?.body).toEqual({ category: "ride_dispute", description: "1" });
  });

  // ---- chat ----------------------------------------------------------------
  forLangs("K7a", "chat: a whitespace-only message is silently ignored (nothing is sent, no notice)", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Message driver", "مراسلة السائق"));
    await typeInto(t("Message", "الرسالة"), "     ");
    await pressRole("button", t("Send message", "إرسال الرسالة"));
    expect(mockApi.calls("POST /bookings/32/messages")).toHaveLength(0);
    expect(hasText(/limited to 1,000|لا تتجاوز 1000/)).toBe(false);
  });

  forLangs("K7b", "chat: a message of exactly 1000 characters is sent; surrounding spaces are trimmed", async ({ lang, t }) => {
    await atHome(lang, t);
    await press(t("Message driver", "مراسلة السائق"));
    await typeInto(t("Message", "الرسالة"), "  hi  ");
    await pressRole("button", t("Send message", "إرسال الرسالة"));
    expect(mockApi.calls("POST /bookings/32/messages")[0]?.body).toEqual({ body: "hi" });
    await typeInto(t("Message", "الرسالة"), "y".repeat(1000));
    await pressRole("button", t("Send message", "إرسال الرسالة"));
    expect(hasText("y".repeat(1000))).toBe(true);
    expect(mockApi.calls("POST /bookings/32/messages")).toHaveLength(2);
  });

  // ---- ride search ---------------------------------------------------------
  forLangs("K8", "search: a single empty place is rejected, and nothing is asked of the server", async ({ lang, t }) => {
    await atHome(lang, t);
    await openTab(tabs.rides(t));
    const from = t("Pick-up location", "موقع الانطلاق");
    const to = t("Drop-off location", "الوجهة");
    await choosePlace(from, t("Abd", "العب"), place("Abdali", lang).address);
    await press(t("Search rides", "ابحث عن رحلات"));
    expect(hasText(M.searchBad(t))).toBe(true);
    // typing again in a place clears the choice, so it counts as empty
    await choosePlace(to, t("Univ", "الجامع"), place("University", lang).address);
    await typeInto(from, "   ");
    await press(t("Search rides", "ابحث عن رحلات"));
    expect(hasText(M.searchBad(t))).toBe(true);
    expect(mockApi.calls("GET /rides/search")).toHaveLength(0);
  });

  // ---- wallet top-up -------------------------------------------------------
  // K9 (the top-up amount boundaries) moved to section W (W5), where the whole form is tested.

  // ---- driver: create ride and apply ---------------------------------------
  async function atDriverHome(lang: Lang, t: Tr) {
    await atHome(lang, t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
  }

  // K10 (the create-ride seats) moved to section Y: the form now checks the places, the departure window and the vehicle's seats.

});
