/**
 * Section O: the role does not change by navigating (Phase 2F-5, DI-12).
 *
 * `tabTo("driverHome" | "requests")` used to call setIsDriver(true). It was never reachable
 * from a passenger, so removing it must change nothing. These tests pin what must stay true:
 * a driver stays a driver while moving through the driver screens, and a passenger never gets
 * the driver tab bar or a driver screen from the tabs.
 */
import { describe, expect } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import {
  forLangs,
  isAt,
  login,
  openTab,
  press,
  rows,
  startApp,
  tabs,
} from "../helpers";

describe("O. The role does not change by navigating", () => {
  forLangs("O1", "a driver who opens Requests, Messages and Home stays a driver", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    await openTab(tabs.settings(t));
    await press(rows.switchRole(t));
    expect(isAt.driverHome(t)).toBe(true);

    await press(t("Manage requests", "إدارة الطلبات")); // tabTo("requests")
    expect(isAt.requests(t)).toBe(true);
    await openTab(tabs.messages(t));
    expect(isAt.chat(t)).toBe(true);
    await openTab(tabs.home(t));
    expect(isAt.driverHome(t)).toBe(true);
    // still the driver tab bar: Messages is there, Rides is not
    expect(screen.getByRole("tab", { name: tabs.messages(t) })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: tabs.rides(t) })).toBeNull();
  });

  forLangs("O2", "a passenger never gets the driver tab bar or a driver screen from the tabs", async ({ lang, t }) => {
    await startApp(lang);
    await login(t);
    for (const tab of [tabs.rides(t), tabs.map(t), tabs.settings(t), tabs.home(t)]) {
      await openTab(tab);
      expect(screen.queryByRole("tab", { name: tabs.messages(t) })).toBeNull();
      expect(screen.getByRole("tab", { name: tabs.rides(t) })).toBeTruthy();
      expect(isAt.driverHome(t)).toBe(false);
      expect(isAt.requests(t)).toBe(false);
    }
    expect(isAt.home(t)).toBe(true);
  });
});
