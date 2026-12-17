/**
 * Section A: Authentication against the backend (mock route table). Mirrors docs/SMOKE_TEST_CHECKLIST.md A1-A28.
 * Every test runs in English and in Arabic (switched with the in-app toggle).
 */
import { afterEach, beforeEach, describe, expect, jest } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { screen } from "@testing-library/react-native";
import { apiError } from "../apiFixtures";
import {
  advance,
  forLangs,
  hasText,
  isAt,
  login,
  mockApi,
  openTab,
  press,
  pressLast,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  valueOfPlaceholder,
  SIGNUP_PASSWORD,
  type Tr,
} from "../helpers";

const screen_count = (text: string | RegExp): number => screen.queryAllByText(text).length;

const signupFlowToOtp = async (t: Tr, name = "Lina Haddad", password = SIGNUP_PASSWORD) => {
  await press(t("Sign up", "إنشاء حساب"));
  await typeInto(t("Full name", "الاسم الكامل"), name);
  await typeInto(t("Phone number", "رقم الهاتف"), "0791112222");
  await typeInto(t("Password", "كلمة المرور"), password);
  await press(t("Continue", "متابعة"));
};

const type5 = async (t: Tr, code = "12345") => typeInto(t("Verification code", "رمز التحقق"), code);

const onOtp = (t: Tr) => hasText(t("Verify your phone", "تحقق من هاتفك"));

const toNewPasswordStep = async (t: Tr) => {
  await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
  await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
  await press(t("Continue", "متابعة"));
  await type5(t);
  await press(t("Verify", "تحقق"));
};

const saveNewPassword = async (t: Tr, password = "Abcdefgh1234!") => {
  await typeInto(t("New password", "كلمة المرور الجديدة"), password);
  await typeInto(t("Confirm new password", "تأكيد كلمة المرور الجديدة"), password);
  await press(t("Save new password", "حفظ كلمة المرور"));
};

const msg = {
  loginInvalid: (t: Tr) => t("Enter your Jordanian mobile number and your password.", "أدخل رقم هاتفك الأردني وكلمة المرور."),
  signupInvalid: (t: Tr) =>
    t(
      "Enter your name, a Jordanian mobile number, and a password of 8 to 64 characters with at least one letter and one digit.",
      "أدخل اسمك ورقم هاتف أردني وكلمة مرور من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل.",
    ),
  wrongCode: (t: Tr) => t("The code is wrong or has expired.", "الرمز غير صحيح أو انتهت صلاحيته."),
};

describe("A. Authentication", () => {
  forLangs("A1", "launch shows the login screen with a language toggle", async ({ lang, t }) => {
    await startApp("en");
    expect(hasText("Login")).toBe(true);
    expect(hasText("العربية")).toBe(true);
    if (lang === "ar") {
      await press("العربية");
      expect(hasText("تسجيل الدخول")).toBe(true);
    }
    void t;
  });

  forLangs("A2", "toggle switches the whole screen language and back", async ({ lang, t }) => {
    await startApp(lang);
    expect(hasText(t("Login", "تسجيل الدخول"))).toBe(true);
    expect(hasText(t("Forgot password?", "هل نسيت كلمة المرور؟"))).toBe(true);
    await press(t("العربية", "English"));
    expect(hasText(t("تسجيل الدخول", "Login"))).toBe(true);
    expect(hasText(t("هل نسيت كلمة المرور؟", "Forgot password?"))).toBe(true);
  });

  forLangs("A3", "login with empty fields shows the validation notice and calls nothing", async ({ lang, t }) => {
    await startApp(lang);
    await press(t("Login", "تسجيل الدخول"));
    expect(hasText(msg.loginInvalid(t))).toBe(true);
    expect(isAt.home(t)).toBe(false);
    expect(mockApi.calls("POST /auth/login")).toHaveLength(0);
  });

  forLangs("A4", "valid login opens Home with the backend's user, and keeps the session", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    expect(isAt.home(t)).toBe(true);
    // the backend's user: its name is on Settings (Home has no greeting)
    await openTab(tabs.settings(t));
    expect(hasText("Maya Al-Salem")).toBe(true);
    expect(mockApi.calls("POST /auth/login")[0]?.body).toEqual({ phone: "+962790000000", password: "abc123" });
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBe("test-token");
  });

  forLangs("A5", "after logout the login password field is empty", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    expect(isAt.login(t)).toBe(true);
    expect(valueOfPlaceholder("••••••••")).toBe("");
  });

  forLangs("A6", "sign up with a 1-character name shows the notice", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t, "L");
    expect(hasText(msg.signupInvalid(t))).toBe(true);
    expect(mockApi.calls("POST /auth/register")).toHaveLength(0);
  });

  forLangs("A7", "sign up with valid data registers and opens the OTP screen", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t);
    expect(onOtp(t)).toBe(true);
    expect(mockApi.calls("POST /auth/register")[0]?.body).toEqual({ fullName: "Lina Haddad", phone: "+962791112222", password: SIGNUP_PASSWORD });
  });

  forLangs("A8", "OTP ignores letters; only digits are kept", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t);
    await type5(t, "ab12cd");
    expect(valueOfLabel(t("Verification code", "رمز التحقق"))).toBe("12");
  });

  forLangs("A9", "Verify with fewer than 5 digits shows the notice", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t);
    await type5(t, "123");
    await press(t("Verify", "تحقق"));
    expect(hasText(t("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."))).toBe(true);
    expect(onOtp(t)).toBe(true);
    expect(mockApi.calls("POST /auth/register/verify")).toHaveLength(0);
  });

  describe("OTP timers (fake timers)", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    forLangs("A10", "resend and expiry timers count down from the server's wait", async ({ lang, t }) => {
      await startApp(lang);
      await signupFlowToOtp(t);
      expect(hasText(t("Resend available in 60s", "إعادة الإرسال بعد 60 ث"))).toBe(true);
      expect(hasText(t("Code expires in 5:00", "تنتهي صلاحية الرمز خلال 5:00"))).toBe(true);
      await advance(10_000);
      expect(hasText(t("Resend available in 50s", "إعادة الإرسال بعد 50 ث"))).toBe(true);
      expect(hasText(t("Code expires in 4:50", "تنتهي صلاحية الرمز خلال 4:50"))).toBe(true);
    });

    forLangs("A11", "Resend appears at 0 s, asks the server for a code and restarts both timers", async ({ lang, t }) => {
      await startApp(lang);
      await signupFlowToOtp(t);
      await advance(60_000);
      // static "Resend code" text plus the pressable one; the pressable is last
      expect(screen_count(t("Resend code", "إعادة إرسال الرمز"))).toBe(2);
      await pressLast(t("Resend code", "إعادة إرسال الرمز"));
      expect(mockApi.calls("POST /auth/otp/resend")[0]?.body).toEqual({ phone: "+962791112222", purpose: "register" });
      expect(hasText(t("A new code was sent.", "تم إرسال رمز جديد."))).toBe(true);
      expect(hasText(t("Resend available in 60s", "إعادة الإرسال بعد 60 ث"))).toBe(true);
      expect(hasText(t("Code expires in 5:00", "تنتهي صلاحية الرمز خلال 5:00"))).toBe(true);
    });

    forLangs("A12", "after expiry Verify is blocked with an 'expired' notice", async ({ lang, t }) => {
      await startApp(lang);
      await signupFlowToOtp(t);
      await advance(300_000);
      expect(hasText(t("Code expires in 0:00", "تنتهي صلاحية الرمز خلال 0:00"))).toBe(true);
      await type5(t);
      await press(t("Verify", "تحقق"));
      expect(hasText(t("This code has expired. Ask for a new code.", "انتهت صلاحية الرمز. اطلب رمزاً جديداً."))).toBe(true);
      expect(onOtp(t)).toBe(true);
      expect(isAt.home(t)).toBe(false);
    });

    forLangs("A13b", "a resend refused as too soon restarts the wait from the server's retryAfterSec", async ({ lang, t }) => {
      await startApp(lang);
      await signupFlowToOtp(t);
      await advance(60_000);
      mockApi.on("POST /auth/otp/resend", 429, apiError("OTP_RESEND_TOO_SOON", { retryAfterSec: 25 }));
      await pressLast(t("Resend code", "إعادة إرسال الرمز"));
      expect(hasText(t("Resend available in 25s", "إعادة الإرسال بعد 25 ث"))).toBe(true);
      expect(hasText(t("Wait a moment before asking for another code.", "انتظر قليلاً قبل طلب رمز آخر."))).toBe(true);
    });
  });

  forLangs("A13", "5 digits after sign up verify the code and open Home signed in with the entered name", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t);
    await type5(t);
    await press(t("Verify", "تحقق"));
    expect(mockApi.calls("POST /auth/register/verify")[0]?.body).toEqual({ phone: "+962791112222", code: "12345" });
    expect(isAt.home(t)).toBe(true);
    await openTab(tabs.settings(t));
    expect(hasText("Lina Haddad")).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBe("test-token");
  });

  forLangs("A14", "forgot password with empty phone shows the notice", async ({ lang, t }) => {
    await startApp(lang);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    expect(hasText(t("Reset password", "إعادة تعيين كلمة المرور"))).toBe(true);
    await press(t("Continue", "متابعة"));
    expect(hasText(t("Enter a valid Jordanian mobile number.", "أدخل رقم هاتف أردني صحيحاً."))).toBe(true);
    expect(mockApi.calls("POST /auth/password/forgot")).toHaveLength(0);
  });

  forLangs("A15", "forgot flow asks for a code and reaches the 'Set a new password' step", async ({ lang, t }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    expect(mockApi.calls("POST /auth/password/forgot")[0]?.body).toEqual({ phone: "+962790000000" });
    expect(hasText(t("Set a new password", "أنشئ كلمة مرور جديدة"))).toBe(true);
  });

  forLangs("A16", "a new password without a digit, or mismatched, is rejected", async ({ lang, t }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    await typeInto(t("New password", "كلمة المرور الجديدة"), "abcdefghij");
    await typeInto(t("Confirm new password", "تأكيد كلمة المرور الجديدة"), "different");
    await press(t("Save new password", "حفظ كلمة المرور"));
    expect(
      hasText(
        t(
          "Use 8 to 64 characters with at least one letter and one digit, and make both fields match.",
          "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل، وتأكد من تطابق الحقلين.",
        ),
      ),
    ).toBe(true);
    expect(hasText(t("Set a new password", "أنشئ كلمة مرور جديدة"))).toBe(true);
    expect(mockApi.calls("POST /auth/password/reset")).toHaveLength(0);
  });

  forLangs("A17", "a valid matching password is reset with the code and returns to Login with a notice", async ({ lang, t }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    await saveNewPassword(t);
    expect(mockApi.calls("POST /auth/password/reset")[0]?.body).toEqual({ phone: "+962790000000", code: "12345", newPassword: "Abcdefgh1234!" });
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your password was changed. Log in with the new password.", "تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة."))).toBe(true);
  });

  forLangs("A18", "login password field is empty after a reset (not pre-filled)", async ({ lang, t }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    await saveNewPassword(t);
    expect(valueOfPlaceholder("••••••••")).toBe("");
  });

  forLangs("A19", "sign up with a password without a digit stays on Sign up; the placeholder names the rule", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t, "Lina Haddad", "secretpassword");
    expect(hasText(msg.signupInvalid(t))).toBe(true);
    expect(hasText(t("Create your account", "أنشئ حسابك"))).toBe(true);
    expect(screen.getByLabelText(t("Password", "كلمة المرور")).props.placeholder).toBe(
      t("8+ characters, a letter and a digit", "8 أحرف على الأقل، حرف ورقم"),
    );
  });

  forLangs("A20", "a wrong password shows the server's message and the attempts left", async ({ lang, t }) => {
    await startApp(lang);
    mockApi.on("POST /auth/login", 401, apiError("INVALID_CREDENTIALS", { attemptsLeft: 3 }));
    await login(t);
    expect(isAt.login(t)).toBe(true);
    expect(
      hasText(
        t(
          "Wrong phone number or password. Attempts left before sign-in is locked: 3.",
          "رقم الهاتف أو كلمة المرور غير صحيحة. المحاولات المتبقية قبل قفل تسجيل الدخول: 3.",
        ),
      ),
    ).toBe(true);
  });

  forLangs("A21", "a locked sign-in sends an unlock code; verifying it returns to Login", async ({ lang, t }) => {
    await startApp(lang);
    mockApi.on("POST /auth/login", 423, apiError("LOGIN_LOCKED", { otpRequired: true }));
    await login(t);
    expect(onOtp(t)).toBe(true);
    expect(mockApi.calls("POST /auth/otp/resend")[0]?.body).toEqual({ phone: "+962790000000", purpose: "login_unlock" });
    expect(hasText(/Too many failed attempts|محاولات فاشلة كثيرة/)).toBe(true);
    await type5(t);
    await press(t("Verify", "تحقق"));
    expect(mockApi.calls("POST /auth/login/unlock")[0]?.body).toEqual({ phone: "+962790000000", code: "12345" });
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Sign-in is unlocked. Log in with your password.", "تم فتح تسجيل الدخول. سجّل الدخول بكلمة المرور."))).toBe(true);
  });

  forLangs("A22", "a suspended or banned account sees why it cannot sign in", async ({ lang, t }) => {
    await startApp(lang);
    mockApi.on("POST /auth/login", 403, apiError("ACCOUNT_SUSPENDED"));
    await login(t);
    expect(hasText(t("This account is suspended. Contact EcoRide support.", "هذا الحساب موقوف. تواصل مع دعم EcoRide."))).toBe(true);
    mockApi.on("POST /auth/login", 403, apiError("ACCOUNT_BANNED"));
    await press(t("Login", "تسجيل الدخول"));
    expect(isAt.login(t)).toBe(true);
  });

  forLangs("A23", "sign up with a registered phone stays on Sign up with the server's message", async ({ lang, t }) => {
    await startApp(lang);
    mockApi.on("POST /auth/register", 409, apiError("PHONE_ALREADY_REGISTERED"));
    await signupFlowToOtp(t);
    expect(onOtp(t)).toBe(false);
    expect(hasText(t("This phone number is already registered. Log in instead.", "رقم الهاتف مسجّل مسبقاً. سجّل الدخول بدلاً من ذلك."))).toBe(true);
  });

  forLangs("A24", "a wrong sign-up code keeps the OTP screen with the server's message", async ({ lang, t }) => {
    await startApp(lang);
    await signupFlowToOtp(t);
    mockApi.on("POST /auth/register/verify", 422, apiError("OTP_INVALID_OR_EXPIRED"));
    await type5(t);
    await press(t("Verify", "تحقق"));
    expect(onOtp(t)).toBe(true);
    expect(hasText(msg.wrongCode(t))).toBe(true);
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBeNull();
  });

  forLangs("A25", "a reset refused for a wrong code goes back to the OTP step", async ({ lang, t }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    mockApi.on("POST /auth/password/reset", 422, apiError("OTP_INVALID_OR_EXPIRED"));
    await saveNewPassword(t);
    expect(onOtp(t)).toBe(true);
    expect(hasText(msg.wrongCode(t))).toBe(true);
    expect(valueOfLabel(t("Verification code", "رمز التحقق"))).toBe("");
  });

  forLangs("A26", "phone numbers are accepted in every Jordanian form and sent as +9627...", async ({ lang, t }) => {
    await startApp(lang);
    await typeInto(t("Phone number", "رقم الهاتف"), "+962 79 000 0000");
    await typeInto(t("Password", "كلمة المرور"), "abc123");
    await press(t("Login", "تسجيل الدخول"));
    expect(mockApi.calls("POST /auth/login")[0]?.body).toEqual({ phone: "+962790000000", password: "abc123" });
  });

  forLangs("A27", "without a connection, login shows a clear message and stays on Login", async ({ lang, t }) => {
    await startApp(lang);
    mockApi.offline("POST /auth/login");
    await login(t);
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Cannot reach the EcoRide server. Check your connection and try again.", "تعذّر الوصول إلى خادم EcoRide. تحقق من اتصالك وحاول مجدداً."))).toBe(true);
  });

  forLangs("A28b", "logging out with a token the server already revoked shows no \"session ended\" notice", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    mockApi.on("POST /auth/logout", 401, apiError("UNAUTHENTICATED"));
    await openTab(tabs.settings(t));
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your session ended. Log in again.", "انتهت جلستك. سجّل الدخول مجدداً."))).toBe(false);
  });

  forLangs("A28", "logout tells the server and forgets the stored session", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    expect(mockApi.calls("POST /auth/logout")[0]?.headers.Authorization).toBe("Bearer test-token");
    expect(await SecureStore.getItemAsync("ecoride.userToken")).toBeNull();
    expect(isAt.login(t)).toBe(true);
  });
});
