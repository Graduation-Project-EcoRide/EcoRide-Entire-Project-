import React, { createContext, useCallback, useContext, useState } from "react";
import { isAuthScreen } from "../navigation/routes";
import type { ScreenId, TabTarget } from "../types";
import { useAppControl } from "./AppStateContext";
import { INITIAL_NAVIGATION_STATE as INITIAL } from "./initialState";
import { useSessionRole } from "./SessionContext";

type NavigationState = typeof INITIAL;

type Navigation = {
  screen: ScreenId;
  /** Screens to return to, oldest first. `back()` pops the last one. */
  history: ScreenId[];
  /** The message shown under the header; cleared on every navigation. */
  notice: string;
  /** `nextNotice` lets a caller show a message on the destination screen. */
  go: (next: ScreenId, nextNotice?: string) => void;
  /** Open `next` as the new root screen: the history is cleared. The notice is optional. */
  replaceWith: (next: ScreenId, nextNotice?: string) => void;
  /** Show a message under the header on the current screen. */
  showNotice: (message: string) => void;
  clearNotice: () => void;
  /** Open a bottom-tab screen; the history is cleared. */
  tabTo: (next: TabTarget) => void;
  back: () => void;
  /** Logout: back to the starting screen with no history and no notice. */
  resetNavigation: () => void;
};

const NavigationContext = createContext<Navigation | null>(null);

/**
 * Navigation state and the actions that change it. It sits inside the session and app-state
 * providers because `back()` reads the role (the home it falls back to) and resets the
 * password-reset fields. Navigating never changes the role: only the Settings role switch does.
 */
export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const { isDriver } = useSessionRole();
  const { setResetStage, setNewPassword, setConfirmPassword } = useAppControl();
  const [screen, setScreen] = useState(INITIAL.screen);
  const [history, setHistory] = useState(INITIAL.history);
  const [notice, setNotice] = useState(INITIAL.notice);

  // `nextNotice` lets a caller show a message on the destination screen;
  // without it the notice is cleared, as before.
  const go = (next: ScreenId, nextNotice = "") => {
    setNotice(nextNotice);
    setHistory((current) => [...current, screen]);
    setScreen(next);
  };

  const replaceWith = (next: ScreenId, nextNotice = "") => {
    setNotice(nextNotice);
    setHistory([]);
    setScreen(next);
  };

  const showNotice = (message: string) => setNotice(message);

  const clearNotice = () => setNotice("");

  const tabTo = (next: TabTarget) => {
    setNotice("");
    setHistory([]);
    setScreen(next);
  };

  const back = () => {
    setNotice("");
    if (history.length === 0) {
      if (isAuthScreen(screen)) {
        // Never fall through to an app screen from the auth flow.
        setResetStage(0);
        setNewPassword("");
        setConfirmPassword("");
        setScreen("login");
        return;
      }
      setScreen(isDriver ? "driverHome" : "home");
      return;
    }
    if (screen === "forgot") {
      setResetStage(0);
      setNewPassword("");
      setConfirmPassword("");
    }
    const target = history[history.length - 1];
    if (target === undefined) return; // history is never empty here: the empty case returned above
    setScreen(target);
    setHistory(history.slice(0, -1));
  };

  // The typed map makes TypeScript fail if a key is added to INITIAL_NAVIGATION_STATE without a
  // setter here, so logout cannot silently drift from the starting values.
  const resetNavigation = useCallback(() => {
    const setters: { [K in keyof NavigationState]: (value: NavigationState[K]) => void } = {
      screen: setScreen,
      history: setHistory,
      notice: setNotice,
    };
    (Object.keys(INITIAL) as (keyof NavigationState)[]).forEach((key) => {
      (setters[key] as (value: unknown) => void)(INITIAL[key]);
    });
  }, []);

  // Not memoized: `go`, `tabTo` and `back` read the current screen and history, so the value
  // changes with every navigation anyway.
  const value: Navigation = {
    screen,
    history,
    notice,
    go,
    replaceWith,
    showNotice,
    clearNotice,
    tabTo,
    back,
    resetNavigation,
  };

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): Navigation {
  const value = useContext(NavigationContext);
  if (!value) throw new Error("useNavigation must be used inside <NavigationProvider>");
  return value;
}
