/**
 * Section N: Android hardware Back subscription (Phase 2F-3, DI-04).
 *
 * The app must subscribe to the hardware Back key ONCE and keep that single handler up to date,
 * instead of removing and re-adding the listener on every render. The behavior seen by the user
 * is the same either way (B, G and H2 cover it); N1 pins the subscription count and N2 pins a
 * longer Back sequence that depends on the handler always seeing the latest screen.
 */
import { describe, expect, jest } from "@jest/globals";
import { BackHandler } from "react-native";
import {
  arrowBack,
  forLangs,
  hardwareBack,
  hasText,
  isAt,
  login,
  openTab,
  press,
  rows,
  startApp,
  tabs,
} from "../helpers";

describe("N. Android hardware Back", () => {
  forLangs("N1", "hardware Back is subscribed once, however many screens are visited", async ({ lang, t }) => {
    const add = jest.spyOn(BackHandler, "addEventListener");
    try {
      await startApp(lang);
      await login(t);
      await openTab(tabs.settings(t));
      await press(rows.help(t));
      await arrowBack(t);
      await openTab(tabs.activity(t));
      await openTab(tabs.messages(t));
      await openTab(tabs.settings(t));
      const subscriptions = add.mock.calls.filter(([event]) => event === "hardwareBackPress").length;
      expect(subscriptions).toBe(1);
    } finally {
      add.mockRestore();
    }
  });

  forLangs("N2", "one handler follows the screen: pushed screen, logout dialog, then leaving the app", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.help(t));
    expect(isAt.support(t)).toBe(true);

    // a pushed screen: Back returns to Settings and does not leave the app
    expect(await hardwareBack()).toBe(false);
    expect(isAt.settings(t)).toBe(true);

    // the logout dialog: Back closes it and stays on Settings
    await press(t("Log out", "تسجيل الخروج"));
    expect(hasText(t("Log out?", "تسجيل الخروج؟"))).toBe(true);
    expect(await hardwareBack()).toBe(false);
    expect(hasText(t("Log out?", "تسجيل الخروج؟"))).toBe(false);
    expect(isAt.settings(t)).toBe(true);

    // a root screen: nothing consumes Back, so the OS would leave the app
    expect(await hardwareBack()).toBe(true);
  });
});
