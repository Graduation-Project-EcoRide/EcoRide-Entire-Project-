import { useEffect, useEffectEvent, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Button, Notice, Txt } from "../components/primitives";
import { BottomTabs } from "../components/BottomTabs";
import { AppIcon, BrandMark } from "../components/shared";
import { logout as logoutRequest } from "../api/auth";
import { setUnauthorizedHandler } from "../api/client";
import { errorMessage } from "../api/errors";
import { notificationText } from "../notifications/describe";
import { UnreadDot } from "../notifications/UnreadDot";
import { useStoppedAccount } from "../notifications/useStoppedAccount";
import { useEndSession } from "../state/useEndSession";
import { palette, radius } from "../theme";
import { useAndroidBack } from "../hooks";
import { useLocale } from "../i18n/LocaleContext";
import { activeTab, isAuthScreen, routeTitle, showsBackArrow, showsTabBar } from "../navigation/routes";
import { useSession, useSessionRole } from "../state/SessionContext";
import type { ScreenId } from "../types";
import { useAppControl } from "../state/AppStateContext";
import { useNavigation } from "../state/NavigationContext";
import { ScreenRouter } from "../screens/ScreenRouter";

// While the logout dialog is open, the screen behind it is hidden from VoiceOver (iOS) and TalkBack
// (Android). The props are only added while the dialog is open, so nothing else changes. DI-08.
const hiddenFromAssistiveTech = {
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
} as const;

/**
 * The header title. Become a driver is titled "Driver profile" once the user has applied (the screen then shows the
 * status, not the form). Its own component, so a change to the user re-renders the title and not the shell.
 */
function HeaderTitle({ screen }: { screen: ScreenId }) {
  const { tr } = useLocale();
  const { me, isDriver } = useSession();
  const title = screen === "driverApply" && me?.driver ? (["Driver profile", "ملف السائق"] as const) : routeTitle(screen);
  return (
    <Txt size={20} weight="800" color={isDriver ? palette.teal : palette.green} style={{ flex: 1, textAlign: "center" }}>
      {title ? tr(title[0], title[1]) : "EcoRide"}
    </Txt>
  );
}

export function AppShell() {
  const { rtl, tr } = useLocale();
  const { isDriver, restoreSession } = useSessionRole();
  const { showLogoutConfirm, setShowLogoutConfirm } = useAppControl();
  const { screen, notice, go, tabTo, back, replaceWith, showNotice } = useNavigation();
  const endSession = useEndSession();
  // True until the stored session (if any) has been checked: a loading view instead of a flash of Login.
  const [booting, setBooting] = useState(true);

  // Logout: tell the server without waiting (the device forgets the session either way), then end it here.
  const logout = () => {
    void logoutRequest().catch(() => undefined); // a refused (already revoked) token needs no "session ended" notice
    endSession();
  };

  // The backend refused this session (revoked, expired, suspended): back to Login with a notice. After a suspension or a
  // ban the notice says so, with the reason (the notification arrives before the refusal; the refusal itself has none).
  const takeStopped = useStoppedAccount();
  const onSessionRefused = useEffectEvent(() => {
    const stopped = takeStopped();
    endSession();
    showNotice(stopped ? notificationText(stopped, tr) : tr("Your session ended. Log in again.", "انتهت جلستك. سجّل الدخول مجدداً."));
  });
  useEffect(() => {
    setUnauthorizedHandler(() => onSessionRefused());
    return () => setUnauthorizedHandler(null);
  }, []);

  // At startup, a stored session opens the home of the user's last mode (UC-ER-02, DI-29).
  const onRestored = useEffectEvent((outcome: { user: { lastMode: "passenger" | "driver" } | null } | { error: unknown }) => {
    if ("user" in outcome) {
      if (outcome.user) replaceWith(outcome.user.lastMode === "driver" ? "driverHome" : "home");
    } else {
      // A stored session the server refused (expired, revoked) says "Your session ended"; no answer at all says so too.
      showNotice(errorMessage(outcome.error, tr));
    }
    setBooting(false);
  });
  useEffect(() => {
    restoreSession().then(
      (user) => onRestored({ user }),
      (error: unknown) => onRestored({ error }),
    );
  }, [restoreSession]);

  const showBack = showsBackArrow(screen);
  // Android hardware Back: close the logout dialog, or use the in-app back
  // navigation on screens that show a back arrow (and on auth sub-screens).
  // On root screens it returns false so the OS keeps its default behavior.
  useAndroidBack(() => {
    if (showLogoutConfirm) {
      setShowLogoutConfirm(false);
      return true;
    }
    if (screen === "login") return false;
    if (isAuthScreen(screen) || showBack) {
      back();
      return true;
    }
    return false;
  });

  const showTabs = showsTabBar(screen);

  if (booting) {
    return (
      <SafeAreaView style={[styles.safe, styles.booting, { backgroundColor: palette.loginBackdrop }]}>
        <StatusBar style="dark" />
        <BrandMark />
        <ActivityIndicator color={palette.green} accessibilityLabel={tr("Loading", "جارٍ التحميل")} />
      </SafeAreaView>
    );
  }

  const isAuth = isAuthScreen(screen);
  if (isAuth) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: screen === "login" ? palette.loginBackdrop : palette.background }]}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          <ScreenRouter />
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.app}
        {...(showLogoutConfirm ? hiddenFromAssistiveTech : {})}
      >
        <View style={[styles.header, rtl && { flexDirection: "row-reverse" }]}>
          {showBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Back", "رجوع")} onPress={back} style={styles.headerAction}>
              <AppIcon name={rtl ? "arrow-forward" : "arrow-back"} color={isDriver ? palette.teal : palette.green} />
            </Pressable>
          ) : (
            <View style={styles.headerAction} />
          )}
          <HeaderTitle screen={screen} />
          <Pressable accessibilityRole="button" accessibilityLabel={tr("Notifications", "الإشعارات")} onPress={() => go("alerts")} style={styles.headerAction}>
            <AppIcon name="notifications-outline" color={isDriver ? palette.teal : palette.green} />
            <UnreadDot />
          </Pressable>
        </View>
        {notice ? (
          <View style={styles.noticeWrap}>
            <Notice>{notice}</Notice>
          </View>
        ) : null}
        <View style={styles.content}><ScreenRouter /></View>
        {showTabs ? (
          <BottomTabs current={activeTab(screen)} driver={isDriver} onSelect={tabTo} />
        ) : null}
      </KeyboardAvoidingView>
      {showLogoutConfirm ? (
        <View style={styles.logoutOverlay} accessibilityViewIsModal>
          <View style={styles.logoutModal}>
            <View style={styles.logoutModalIcon}>
              <AppIcon name="log-out-outline" color={palette.danger} size={28} />
            </View>
            <Txt size={20} weight="800" color={palette.text} style={{ textAlign: "center" }}>
              {tr("Log out?", "تسجيل الخروج؟")}
            </Txt>
            <Txt size={14} color={palette.muted} style={{ textAlign: "center" }}>
              {tr("You will be returned to the login screen.", "ستعود إلى شاشة تسجيل الدخول.")}
            </Txt>
            <Button
              title={tr("Log out", "تسجيل الخروج")}
              onPress={logout}
              tone="green"
            />
            <Button
              title={tr("Cancel", "إلغاء")}
              secondary
              onPress={() => setShowLogoutConfirm(false)}
            />
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: palette.background,
  },
  app: {
    flex: 1,
  },
  booting: {
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
  },
  content: {
    flex: 1,
  },
  header: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    backgroundColor: palette.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.line,
  },
  headerAction: {
    width: 42,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeWrap: {
    paddingHorizontal: 18,
    paddingTop: 9,
    backgroundColor: palette.background,
  },
  logoutOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.overlay,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  logoutModal: {
    width: "85%",
    maxWidth: 340,
    backgroundColor: palette.white,
    borderRadius: radius.card,
    padding: 28,
    gap: 16,
    alignItems: "center",
    shadowColor: palette.black,
    shadowOpacity: 0.15,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  logoutModalIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette.dangerSoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
