/**
 * Section P: the OTP timers when the OTP screen is left and opened again (Phase 2F-6).
 *
 * A10-A12 cover one visit to the OTP screen. These pin what happens today on RE-ENTRY, for both
 * ways into it (sign up and forgot password): the timers restart from 60 s and 5:00 every time the
 * screen opens, they do not count while it is closed, and an expired code is fresh again.
 */
import { afterEach, beforeEach, describe, expect, jest } from "@jest/globals";
import {
  advance,
  authArrowBack,
  forLangs,
  hasText,
  isAt,
  press,
  startApp,
  typeInto,
  valueOfLabel,
  type Tr,
  SIGNUP_PASSWORD,
} from "../helpers";

const resend = (t: Tr, s: number) => t(`Resend available in ${s}s`, `إعادة الإرسال بعد ${s} ث`);
const expires = (t: Tr, text: string) => t(`Code expires in ${text}`, `تنتهي صلاحية الرمز خلال ${text}`);
const code = (t: Tr) => t("Verification code", "رمز التحقق");
const onOtp = (t: Tr) => hasText(t("Verify your phone", "تحقق من هاتفك"));

async function signupToOtp(t: Tr) {
  await press(t("Sign up", "إنشاء حساب"));
  await typeInto(t("Full name", "الاسم الكامل"), "Lina Haddad");
  await typeInto(t("Phone number", "رقم الهاتف"), "0791112222");
  await typeInto(t("Password", "كلمة المرور"), SIGNUP_PASSWORD);
  await press(t("Continue", "متابعة"));
}

async function forgotToOtp(t: Tr) {
  await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
  await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
  await press(t("Continue", "متابعة"));
}

describe("P. OTP timers on re-entry (fake timers)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  forLangs("P1", "sign up -> OTP -> back -> OTP: both timers restart and do not run while away", async ({ lang, t }) => {
    await startApp(lang);
    await signupToOtp(t);
    expect(onOtp(t)).toBe(true);
    await advance(20_000);
    expect(hasText(resend(t, 40))).toBe(true);
    expect(hasText(expires(t, "4:40"))).toBe(true);

    await authArrowBack(t); // back to Sign up
    expect(onOtp(t)).toBe(false);
    await advance(30_000); // nothing counts while the OTP screen is closed

    await press(t("Continue", "متابعة")); // OTP again
    expect(onOtp(t)).toBe(true);
    expect(hasText(resend(t, 60))).toBe(true);
    expect(hasText(expires(t, "5:00"))).toBe(true);
    await advance(5_000);
    expect(hasText(resend(t, 55))).toBe(true);
    expect(hasText(expires(t, "4:55"))).toBe(true);
  });

  forLangs("P2", "forgot -> OTP -> back -> OTP: both timers restart and do not run while away", async ({ lang, t }) => {
    await startApp(lang);
    await forgotToOtp(t);
    expect(onOtp(t)).toBe(true);
    await advance(20_000);
    expect(hasText(resend(t, 40))).toBe(true);
    expect(hasText(expires(t, "4:40"))).toBe(true);

    await authArrowBack(t); // back to the forgot-password phone step
    expect(onOtp(t)).toBe(false);
    expect(hasText(t("Reset password", "إعادة تعيين كلمة المرور"))).toBe(true);
    await advance(30_000);

    await press(t("Continue", "متابعة")); // OTP again
    expect(onOtp(t)).toBe(true);
    expect(hasText(resend(t, 60))).toBe(true);
    expect(hasText(expires(t, "5:00"))).toBe(true);
    await advance(5_000);
    expect(hasText(resend(t, 55))).toBe(true);
    expect(hasText(expires(t, "4:55"))).toBe(true);
  });

  forLangs("P3", "an expired code is fresh again after leaving and re-entering (sign up)", async ({ lang, t }) => {
    await startApp(lang);
    await signupToOtp(t);
    await advance(300_000);
    expect(hasText(expires(t, "0:00"))).toBe(true);

    await authArrowBack(t);
    await press(t("Continue", "متابعة"));
    expect(hasText(expires(t, "5:00"))).toBe(true);
    expect(valueOfLabel(code(t))).toBe(""); // the code is cleared on entry too (M2)
    await typeInto(code(t), "12345");
    await press(t("Verify", "تحقق"));
    expect(isAt.home(t)).toBe(true); // not blocked as expired
  });

  forLangs("P4", "the forgot flow's timers are fresh after a sign-up visit to OTP (and the reverse)", async ({ lang, t }) => {
    await startApp(lang);
    await signupToOtp(t);
    await advance(40_000);
    expect(hasText(resend(t, 20))).toBe(true);
    await authArrowBack(t); // Sign up
    await authArrowBack(t); // Login
    expect(isAt.login(t)).toBe(true);
    await forgotToOtp(t);
    expect(onOtp(t)).toBe(true);
    expect(hasText(resend(t, 60))).toBe(true);
    expect(hasText(expires(t, "5:00"))).toBe(true);
  });
});
