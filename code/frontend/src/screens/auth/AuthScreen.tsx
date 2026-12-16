import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Notice, Txt } from "../../components/primitives";
import { AppIcon, BrandMark } from "../../components/shared";
import { palette } from "../../theme";
import { useOtpTimer, useToggleLanguage } from "../../hooks";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { ForgotView } from "./ForgotView";
import { LoginView } from "./LoginView";
import { OtpView } from "./OtpView";
import { SignupView } from "./SignupView";

/**
 * The four auth screens (login, sign up, OTP, forgot password). One component stays mounted while
 * moving between them. It draws the header, the notice and the language button, and owns the OTP
 * timers, which depend on which screen is showing; each view owns its fields and handlers.
 */
export function AuthScreen() {
  const { tr, rtl } = useLocale();
  const { screen, back, notice } = useNavigation();
  const { resetStage, otpResendSeconds } = useAppState();
  const toggleLanguage = useToggleLanguage();
  const otpTimer = useOtpTimer(screen === "otp", otpResendSeconds);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.authPage}
      showsVerticalScrollIndicator={false}
    >
      {screen === "login" ? (
        <View style={styles.authBrand}>
          <BrandMark />
          <Txt size={15} color={palette.muted} style={{ textAlign: "center", marginTop: 6 }}>
            {tr("Shared journeys, lighter footprints.", "رحلات مشتركة وأثر بيئي أقل.")}
          </Txt>
        </View>
      ) : (
        <View style={[styles.authHeader, rtl && { alignItems: "flex-end" }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Back", "رجوع")}
            onPress={back}
            style={styles.backButton}
          >
            <AppIcon name={rtl ? "arrow-forward" : "arrow-back"} />
          </Pressable>
          <Txt size={26} weight="800" color={palette.teal}>
            {screen === "signup"
              ? tr("Create your account", "أنشئ حسابك")
              : screen === "otp"
                ? tr("Verify your phone", "تحقق من هاتفك")
                : tr(resetStage === 2 ? "Set a new password" : "Reset password", resetStage === 2 ? "أنشئ كلمة مرور جديدة" : "إعادة تعيين كلمة المرور")}
          </Txt>
          <Txt size={14} color={palette.muted}>
            {screen === "otp"
              ? tr("Enter the 5-digit code we sent to your phone.", "أدخل الرمز المكوّن من 5 أرقام الذي أرسلناه إلى هاتفك.")
              : screen === "signup"
                ? tr("We will send a 5-digit code to your phone to verify it.", "سنرسل رمزاً من 5 أرقام إلى هاتفك للتحقق منه.")
                : screen === "forgot" && resetStage === 2
                  ? tr("Choose a new password for your account.", "اختر كلمة مرور جديدة لحسابك.")
                  : tr("Enter your phone number. If it has an account, we will send it a code.", "أدخل رقم هاتفك. إذا كان له حساب، سنرسل إليه رمزاً.")}
          </Txt>
        </View>
      )}

      {screen === "login" ? (
        <LoginView />
      ) : screen === "signup" ? (
        <SignupView />
      ) : screen === "otp" ? (
        <OtpView timer={otpTimer} />
      ) : (
        <ForgotView />
      )}
      {notice ? <Notice>{notice}</Notice> : null}
      <Pressable accessibilityRole="button" onPress={toggleLanguage} style={styles.authLanguage}>
        <AppIcon name="language-outline" />
        <Txt size={13} weight="600" color={palette.teal}>
          {rtl ? "English" : "العربية"}
        </Txt>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  authPage: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 27,
    paddingVertical: 24,
    gap: 22,
  },
  authBrand: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 190,
  },
  authHeader: {
    gap: 9,
    alignItems: "flex-start",
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  authLanguage: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 7,
    minHeight: 42,
  },
});
