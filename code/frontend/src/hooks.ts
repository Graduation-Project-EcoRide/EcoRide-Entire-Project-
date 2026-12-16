/** The app's small shared hooks: the Android Back key, the OTP countdowns, the language switch. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { OTP_EXPIRY_SECONDS } from "./constants";
import { useLocale } from "./i18n/LocaleContext";
import { useNavigation } from "./state/NavigationContext";

/**
 * Android hardware Back key. Subscribes once for the life of the component and always calls the
 * latest `handler`, so the handler may close over the current screen and state and change on every
 * render. Return true to consume the press; return false to let the OS do its default (leave the app).
 */
export function useAndroidBack(handler: () => boolean) {
  const latest = useRef(handler);
  // Updated in a layout effect, so the subscription never calls a handler from an older render.
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => latest.current());
    return () => subscription.remove();
  }, []);
}

/**
 * The OTP screen's countdowns: seconds until "Resend code" is offered, and seconds until the code expires.
 * While `active` is true they count down once a second. They restart each time `active` turns true (the OTP
 * screen opens): the resend wait from `resendStart` (the backend's `resendAfterSec` for the code it just sent)
 * and the expiry from the 5 minutes of NFR03. `restart(seconds)` resets both after a new code was sent.
 */
export function useOtpTimer(active: boolean, resendStart: number) {
  const [resendSeconds, setResendSeconds] = useState(resendStart);
  const [expirySeconds, setExpirySeconds] = useState(OTP_EXPIRY_SECONDS);

  const restart = useCallback((resend: number) => {
    setResendSeconds(resend);
    setExpirySeconds(OTP_EXPIRY_SECONDS);
  }, []);

  useEffect(() => {
    if (!active) return;
    // The countdowns must restart each time the OTP screen becomes active (tests P1-P4 pin this), so the
    // reset belongs in this effect and cannot be derived during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    restart(resendStart);
    const timer = setInterval(() => {
      setResendSeconds((remaining) => (remaining > 0 ? remaining - 1 : 0));
      setExpirySeconds((remaining) => (remaining > 0 ? remaining - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [active, restart, resendStart]);

  return { resendSeconds, expirySeconds, restart };
}

/** What `useOtpTimer` returns, for components that receive the timer as a prop. */
export type OtpTimer = ReturnType<typeof useOtpTimer>;

/**
 * Switches the app language and clears the notice (its text is in the old language). Used by the
 * Settings language row and by the language button on the auth screens.
 */
export function useToggleLanguage() {
  const { toggleLanguage } = useLocale();
  const { clearNotice } = useNavigation();
  return () => {
    toggleLanguage();
    clearNotice();
  };
}
