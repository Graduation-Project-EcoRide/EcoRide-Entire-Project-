/**
 * Section T: password fields tell the operating system what they are (Phase 5-8).
 *
 * The OS password manager uses `textContentType` (iOS) and `autoComplete` (Android) to offer a saved
 * password at login and to suggest a strong one when a new password is chosen. The sign-up and reset
 * fields declared nothing. This changes no visible text and no behavior.
 *
 * T1  Login: the password field is the current password
 * T2  Sign up: the password field is a new password
 * T3  Forgot password, last step: both fields are new passwords
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { forLangs, press, startApp, typeInto } from "../helpers";

const hints = (label: string) => {
  const props = screen.getByLabelText(label).props;
  return { textContentType: props.textContentType, autoComplete: props.autoComplete, secure: props.secureTextEntry };
};

describe("T. password field hints", () => {
  forLangs("T1", "login password is the current password", async ({ lang, t }) => {
    await startApp(lang);
    expect(hints(t("Password", "كلمة المرور"))).toEqual({
      textContentType: "password",
      autoComplete: "current-password",
      secure: true,
    });
  });

  forLangs("T2", "sign-up password is a new password", async ({ lang, t }) => {
    await startApp(lang);
    await press(t("Sign up", "إنشاء حساب"));
    expect(hints(t("Password", "كلمة المرور"))).toEqual({
      textContentType: "newPassword",
      autoComplete: "new-password",
      secure: true,
    });
  });

  forLangs("T3", "reset passwords are new passwords", async ({ lang, t }) => {
    await startApp(lang);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
    await press(t("Continue", "متابعة"));
    await typeInto(t("Verification code", "رمز التحقق"), "12345");
    await press(t("Verify", "تحقق"));
    for (const label of [t("New password", "كلمة المرور الجديدة"), t("Confirm new password", "تأكيد كلمة المرور الجديدة")]) {
      expect(hints(label)).toEqual({ textContentType: "newPassword", autoComplete: "new-password", secure: true });
    }
  });
});
