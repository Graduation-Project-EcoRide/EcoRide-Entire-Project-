/**
 * Section Q: Change password from Security (integration Phase 3, decision D3, backend F51).
 *
 * Security > Change password asks for the current and the new password and calls POST /me/password. The user stays
 * signed in: the answer carries a new token that replaces the old one. The logged-out "Forgot password" flow from
 * Login is separate (section A) and still ends on Login.
 *
 * Q1  the form: three password fields that tell the OS what they are
 * Q2  Back (arrow and hardware) returns to Security
 * Q3  invalid input is refused before anything is sent
 * Q4  a wrong current password shows the server's message and stays
 * Q5  Save: the request, the new token is used from then on, back on Security with a notice
 * Q6  reopening starts with empty fields
 * Q7  PIN: the Forgot flow from Login still returns to Login, even after a Security visit
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { apiError } from "../apiFixtures";
import {
  arrowBack,
  authArrowBack,
  forLangs,
  hardwareBack,
  hasText,
  isAt,
  login,
  mockApi,
  openTab,
  press,
  pressLast,
  rows,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";

const changePasswordRow = (t: Tr) => t("Change password", "تغيير كلمة المرور");
const current = (t: Tr) => t("Current password", "كلمة المرور الحالية");
const newPassword = (t: Tr) => t("New password", "كلمة المرور الجديدة");
const confirmPassword = (t: Tr) => t("Confirm new password", "تأكيد كلمة المرور الجديدة");
const save = (t: Tr) => t("Save new password", "حفظ كلمة المرور");

async function atChangePassword(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.security(t));
  await press(changePasswordRow(t));
}

async function fill(t: Tr, values: [string, string, string]) {
  await typeInto(current(t), values[0]);
  await typeInto(newPassword(t), values[1]);
  await typeInto(confirmPassword(t), values[2]);
}

describe("Q. Change password from Security", () => {
  forLangs("Q1", "the form has three password fields that declare what they are", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    expect(isAt.changePassword(t)).toBe(true);
    const hints = (label: string) => {
      const props = screen.getByLabelText(label).props;
      return { textContentType: props.textContentType, autoComplete: props.autoComplete, secure: props.secureTextEntry };
    };
    expect(hints(current(t))).toEqual({ textContentType: "password", autoComplete: "current-password", secure: true });
    expect(hints(newPassword(t))).toEqual({ textContentType: "newPassword", autoComplete: "new-password", secure: true });
    expect(hints(confirmPassword(t))).toEqual({ textContentType: "newPassword", autoComplete: "new-password", secure: true });
  });

  forLangs("Q2", "Back (arrow) returns to Security, and so does the hardware Back key", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    await arrowBack(t);
    expect(isAt.security(t)).toBe(true);
    await press(changePasswordRow(t));
    const exited = await hardwareBack();
    expect(exited).toBe(false);
    expect(isAt.security(t)).toBe(true);
  });

  forLangs("Q3", "an empty current password, a weak new one or a mismatch is refused and nothing is sent", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    await fill(t, ["", "Abcdefgh1234!", "Abcdefgh1234!"]);
    await press(save(t));
    expect(hasText(t("Enter your current password.", "أدخل كلمة المرور الحالية."))).toBe(true);
    await fill(t, ["Test@1234", "short1", "short1"]);
    await press(save(t));
    expect(hasText(t("Use 8 to 64 characters with at least one letter and one digit.", "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل."))).toBe(true);
    await fill(t, ["Test@1234", "Abcdefgh1234!", "Abcdefgh1234?"]);
    await press(save(t));
    expect(hasText(t("The new passwords do not match.", "كلمتا المرور الجديدتان غير متطابقتين."))).toBe(true);
    expect(isAt.changePassword(t)).toBe(true);
    expect(mockApi.calls("POST /me/password")).toHaveLength(0);
  });

  forLangs("Q4", "a wrong current password shows the server's message and stays on the form", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    mockApi.on("POST /me/password", 422, apiError("INVALID_PASSWORD"));
    await fill(t, ["wrong-one", "Abcdefgh1234!", "Abcdefgh1234!"]);
    await press(save(t));
    expect(hasText(t("The password is wrong.", "كلمة المرور غير صحيحة."))).toBe(true);
    expect(isAt.changePassword(t)).toBe(true);
  });

  forLangs("Q5", "Save sends both passwords, keeps the session with the new token and returns to Security", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    await fill(t, ["Test@1234", "Abcdefgh1234!", "Abcdefgh1234!"]);
    await press(save(t));
    expect(mockApi.calls("POST /me/password")[0]?.body).toEqual({ currentPassword: "Test@1234", newPassword: "Abcdefgh1234!" });
    expect(isAt.security(t)).toBe(true);
    expect(isAt.login(t)).toBe(false);
    expect(hasText(t("Password changed. Your other devices were logged out.", "تم تغيير كلمة المرور. تم تسجيل خروج أجهزتك الأخرى."))).toBe(true);
    // the next request uses the new token
    await press(t("Log out on all devices", "تسجيل الخروج على جميع الأجهزة"));
    await press(t("Log out everywhere", "تسجيل الخروج من الجميع"));
    expect(mockApi.calls("POST /auth/logout-all")[0]?.headers.Authorization).toBe("Bearer new-token");
    // Back on Security goes to Settings (the history is intact): checked in D11
  });

  forLangs("Q6", "after Save, reopening Change password starts again with empty fields", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    await fill(t, ["Test@1234", "Abcdefgh1234!", "Abcdefgh1234!"]);
    await press(save(t));
    await press(changePasswordRow(t));
    expect(valueOfLabel(current(t))).toBe("");
    expect(valueOfLabel(newPassword(t))).toBe("");
    expect(valueOfLabel(confirmPassword(t))).toBe("");
  });

  forLangs("Q7", "PIN: the Forgot flow from Login still returns to Login, even after a Security visit", async ({ lang, t }) => {
    await atChangePassword(lang, t);
    await arrowBack(t); // Security
    await arrowBack(t); // Settings
    await press(t("Log out", "تسجيل الخروج"));
    await pressLast(t("Log out", "تسجيل الخروج"));
    expect(isAt.login(t)).toBe(true);
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    await typeInto(t("Phone number", "رقم الهاتف"), "0790000000");
    await press(t("Continue", "متابعة"));
    await typeInto(t("Verification code", "رمز التحقق"), "12345");
    await press(t("Verify", "تحقق"));
    // Back from the new-password step goes to Login (B5)
    await authArrowBack(t);
    expect(isAt.login(t)).toBe(true);
    // and Save resets the password on the server and goes to Login with its notice (A17)
    await press(t("Forgot password?", "هل نسيت كلمة المرور؟"));
    await press(t("Continue", "متابعة"));
    await typeInto(t("Verification code", "رمز التحقق"), "12345");
    await press(t("Verify", "تحقق"));
    await typeInto(newPassword(t), "Abcdefgh1234!");
    await typeInto(confirmPassword(t), "Abcdefgh1234!");
    await press(t("Save new password", "حفظ كلمة المرور"));
    expect(isAt.login(t)).toBe(true);
    expect(hasText(t("Your password was changed. Log in with the new password.", "تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة."))).toBe(true);
    expect(mockApi.calls("POST /auth/password/reset")).toHaveLength(1);
  });
});
