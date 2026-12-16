/**
 * Section B: Back behavior in the auth flow. Each case is tested with the
 * on-screen arrow AND the Android hardware Back key, in both languages.
 */
import { describe, expect, it } from "@jest/globals";
import {
  authArrowBack,
  hardwareBack,
  hasLabel,
  hasText,
  isAt,
  press,
  startApp,
  typeInto,
  type Lang,
  type Tr,
  makeTr,
  SIGNUP_PASSWORD,
} from "../helpers";

type Method = "arrow" | "hardware";
const methods: Method[] = ["arrow", "hardware"];

async function goBack(method: Method, t: Tr): Promise<boolean> {
  if (method === "arrow") {
    await authArrowBack(t);
    return false;
  }
  return hardwareBack();
}

const toOtpFromSignup = async (t: Tr) => {
  await press(t("Sign up", "إنشاء حساب"));
  await typeInto(t("Full name", "الاسم الكامل"), "Lina Haddad");
  await typeInto(t("Phone number", "رقم الهاتف"), "0791112222");
  await typeInto(t("Password", "كلمة المرور"), SIGNUP_PASSWORD);
  await press(t("Continue", "متابعة"));
};

const toOtpFromForgot = async (t: Tr) => {
  await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
  await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
  await press(t("Continue", "متابعة"));
};

const toNewPasswordStep = async (t: Tr) => {
  await toOtpFromForgot(t);
  await typeInto(t("Verification code", "رمز التحقق"), "12345");
  await press(t("Verify", "تحقق"));
};

function each(id: string, title: string, fn: (c: { lang: Lang; t: Tr; method: Method }) => Promise<void>) {
  for (const lang of ["en", "ar"] as const) {
    for (const method of methods) {
      it(`${id} [${lang}] [${method}]: ${title}`, async () => {
        await fn({ lang, t: makeTr(lang), method });
      });
    }
  }
}

describe("B. Back in auth", () => {
  each("B1", "Sign up -> Login", async ({ lang, t, method }) => {
    await startApp(lang);
    await press(t("Sign up", "إنشاء حساب"));
    expect(hasText(t("Create your account", "أنشئ حسابك"))).toBe(true);
    const exited = await goBack(method, t);
    expect(exited).toBe(false);
    expect(isAt.login(t)).toBe(true);
  });

  each("B2", "OTP (from sign up) -> Sign up", async ({ lang, t, method }) => {
    await startApp(lang);
    await toOtpFromSignup(t);
    expect(hasText(t("Verify your phone", "تحقق من هاتفك"))).toBe(true);
    await goBack(method, t);
    expect(hasText(t("Create your account", "أنشئ حسابك"))).toBe(true);
  });

  each("B3", "Forgot (phone step) -> Login", async ({ lang, t, method }) => {
    await startApp(lang);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    expect(hasText(t("Reset password", "إعادة تعيين كلمة المرور"))).toBe(true);
    await goBack(method, t);
    expect(isAt.login(t)).toBe(true);
  });

  each("B4", "OTP (from forgot) -> Forgot", async ({ lang, t, method }) => {
    await startApp(lang);
    await toOtpFromForgot(t);
    expect(hasText(t("Verify your phone", "تحقق من هاتفك"))).toBe(true);
    await goBack(method, t);
    expect(hasText(t("Reset password", "إعادة تعيين كلمة المرور"))).toBe(true);
  });

  each("B5", "back from the new-password step goes to Login, never Home", async ({ lang, t, method }) => {
    await startApp(lang);
    await toNewPasswordStep(t);
    expect(hasText(t("Set a new password", "أنشئ كلمة مرور جديدة"))).toBe(true);
    await goBack(method, t);
    expect(isAt.home(t)).toBe(false);
    expect(isAt.login(t)).toBe(true);
  });

  for (const lang of ["en", "ar"] as const) {
    it(`B6 [${lang}]: Login has no back arrow and hardware Back leaves the app`, async () => {
      const t = makeTr(lang);
      await startApp(lang);
      expect(isAt.login(t)).toBe(true);
      expect(hasLabel(t("Back", "رجوع"))).toBe(false);
      const exited = await hardwareBack();
      expect(exited).toBe(true);
      expect(isAt.login(t)).toBe(true);
    });
  }
});
