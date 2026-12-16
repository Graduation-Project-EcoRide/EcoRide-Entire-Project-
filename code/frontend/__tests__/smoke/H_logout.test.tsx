/**
 * Section H: Logout. Mirrors docs/SMOKE_TEST_CHECKLIST.md H1-H6. H7 is automated only (DI-08).
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { place } from "../apiFixtures";
import {
  arrowBack,
  forLangs,
  hardwareBack,
  hasText,
  isAt,
  choosePlace,
  login,
  openTab,
  press,
  pressLast,
  pressRole,
  rows,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";

const logoutLabel = (t: Tr) => t("Log out", "تسجيل الخروج");
const dialogTitle = (t: Tr) => t("Log out?", "تسجيل الخروج؟");

async function atSettings(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
}

describe("H. Logout", () => {
  forLangs("H1", "Log out opens the confirmation dialog", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(logoutLabel(t));
    expect(hasText(dialogTitle(t))).toBe(true);
  });

  forLangs("H2", "hardware Back closes the dialog and stays on Settings", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(logoutLabel(t));
    const exited = await hardwareBack();
    expect(exited).toBe(false);
    expect(hasText(dialogTitle(t))).toBe(false);
    expect(isAt.settings(t)).toBe(true);
  });

  forLangs("H3", "Cancel closes the dialog", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(logoutLabel(t));
    await press(t("Cancel", "إلغاء"));
    expect(hasText(dialogTitle(t))).toBe(false);
    expect(isAt.settings(t)).toBe(true);
  });

  forLangs("H4", "confirming returns to Login and keeps the language", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(logoutLabel(t));
    await pressLast(logoutLabel(t));
    expect(isAt.login(t)).toBe(true);
    // language kept: the login screen is still in the language we were using
    expect(hasText(t("Forgot password?", "هل نسيت كلمة المرور؟"))).toBe(true);
  });

  forLangs("H5", "after re-login session data is reset to defaults", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);

    // dirty the session: search fields, a chat message, profile name draft
    await openTab(tabs.rides(t));
    await choosePlace(t("Pick-up location", "موقع الانطلاق"), t("Abd", "العب"), place("Abdali", lang).address);
    await openTab(tabs.home(t));
    await press(t("Message driver", "مراسلة السائق"));
    await typeInto(t("Message", "الرسالة"), "to be wiped");
    await arrowBack(t); // passenger chat has no tab bar
    await openTab(tabs.settings(t));
    await press("Maya Al-Salem");
    await typeInto(t("Full name", "الاسم الكامل"), "Wipe Me");
    await arrowBack(t); // Profile has no tab bar; return to Settings with the arrow

    await press(logoutLabel(t));
    await pressLast(logoutLabel(t));
    await login(t);

    // passenger Home, default data
    expect(isAt.home(t)).toBe(true);
    expect(hasText("Sam Khoury")).toBe(true);
    await press(t("Message driver", "مراسلة السائق"));
    expect(valueOfLabel(t("Message", "الرسالة"))).toBe("");
    expect(hasText("I’ll be at the north entrance.")).toBe(true);
    await arrowBack(t); // passenger chat has no tab bar
    await openTab(tabs.rides(t));
    expect(valueOfLabel(t("Pick-up location", "موقع الانطلاق"))).toBe("");
    await openTab(tabs.settings(t));
    await press("Maya Al-Salem");
    expect(valueOfLabel(t("Full name", "الاسم الكامل"))).toBe("Maya Al-Salem"); // the account's name, not the unsaved draft
  });

  forLangs("H6", "logging out in driver mode then in opens the passenger Home", async ({ lang, t }) => {
    await atSettings(lang, t);
    await press(rows.switchRole(t));
    expect(isAt.driverHome(t)).toBe(true);
    await openTab(tabs.settings(t));
    await press(logoutLabel(t));
    await pressLast(logoutLabel(t));
    await login(t);
    expect(isAt.home(t)).toBe(true);
    expect(isAt.driverHome(t)).toBe(false);
  });
  forLangs("H7", "while the dialog is open the screen behind it is hidden from assistive technology (DI-08)", async ({ lang, t }) => {
    await atSettings(lang, t);
    const preferences = t("Preferences", "التفضيلات");
    // before: the Settings screen and the tab bar are reachable
    expect(screen.queryByText(preferences)).toBeTruthy();
    expect(screen.queryAllByRole("tab").length).toBe(4);

    await press(logoutLabel(t));
    expect(hasText(dialogTitle(t))).toBe(true);
    // the dialog is reachable ...
    expect(screen.getByRole("button", { name: t("Cancel", "إلغاء") })).toBeTruthy();
    // ... and the screen behind it is not, although it is still rendered (the layout is unchanged)
    expect(screen.queryByText(preferences)).toBeNull();
    expect(screen.queryAllByRole("tab").length).toBe(0);
    expect(screen.queryByText(preferences, { includeHiddenElements: true })).toBeTruthy();
    // the dialog is marked as a modal view (VoiceOver ignores everything outside it)
    let node = screen.getByText(dialogTitle(t)).parent as { props: Record<string, unknown>; parent: unknown } | null;
    let isModal = false;
    while (node) {
      if (node.props.accessibilityViewIsModal === true) isModal = true;
      node = node.parent as typeof node;
    }
    expect(isModal).toBe(true);

    // closing the dialog gives the screen back
    await press(t("Cancel", "إلغاء"));
    expect(screen.queryByText(preferences)).toBeTruthy();
    expect(screen.queryAllByRole("tab").length).toBe(4);
  });
});
