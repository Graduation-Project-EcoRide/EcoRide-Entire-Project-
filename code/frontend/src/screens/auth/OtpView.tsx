import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Button, Txt } from "../../components/primitives";
import { forgotPassword, resendOtp, unlockLogin, verifyRegistration } from "../../api/auth";
import { errorMessage } from "../../api/errors";
import { OTP_CODE_LENGTH } from "../../constants";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { normalizeJordanMobile, validateOtp } from "../../validation";
import type { OtpTimer } from "../../hooks";
import { authStyles } from "./authStyles";
import { isResendTooSoon, retryAfter } from "./authShared";

export function OtpView({ timer }: { timer: OtpTimer }) {
  const { tr } = useLocale();
  const { replaceWith, showNotice, clearNotice } = useNavigation();
  const { phone, signIn } = useSession();
  const { setPassword, otp, setOtp, otpPurpose, setResetStage, setOtpResendSeconds } = useAppState();
  const { resendSeconds, expirySeconds: otpExpirySeconds, restart: restartOtpTimer } = timer;
  const otpInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [busy, setBusy] = useState(false);
  const mobile = normalizeJordanMobile(phone) ?? phone;

  const submitOtp = async () => {
    const otpCheck = validateOtp({ code: otp, expirySeconds: otpExpirySeconds });
    if (!otpCheck.ok) {
      showNotice(
        otpCheck.reason === "expired"
          ? tr("This code has expired. Ask for a new code.", "انتهت صلاحية الرمز. اطلب رمزاً جديداً.")
          : tr("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."),
      );
      return;
    }
    clearNotice();
    if (otpPurpose === "forgot") {
      // The backend checks the code together with the new password (POST /auth/password/reset).
      setResetStage(2);
      replaceWith("forgot");
      return;
    }
    setBusy(true);
    try {
      if (otpPurpose === "unlock") {
        await unlockLogin(mobile, otp);
        setOtp("");
        replaceWith("login", tr("Sign-in is unlocked. Log in with your password.", "تم فتح تسجيل الدخول. سجّل الدخول بكلمة المرور."));
        return;
      }
      const session = await verifyRegistration(mobile, otp);
      setPassword("");
      setOtp("");
      await signIn(session);
      replaceWith(session.user.lastMode === "driver" ? "driverHome" : "home");
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    try {
      const seconds =
        otpPurpose === "signup"
          ? await resendOtp(mobile, "register")
          : otpPurpose === "unlock"
            ? await resendOtp(mobile, "login_unlock")
            : await forgotPassword(mobile);
      setOtpResendSeconds(seconds);
      restartOtpTimer(seconds);
      showNotice(tr("A new code was sent.", "تم إرسال رمز جديد."));
    } catch (error) {
      if (isResendTooSoon(error)) restartOtpTimer(retryAfter(error));
      showNotice(errorMessage(error, tr));
    }
  };

  return (
    <View style={authStyles.authForm}>
      <View style={styles.otpField}>
        <Txt size={13} weight="600" color={palette.muted}>
          {tr("5-digit verification code", "رمز التحقق المكوّن من 5 أرقام")}
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Enter the 5-digit code", "أدخل الرمز المكوّن من 5 أرقام")}
          onPress={() => otpInputRef.current?.focus()}
          style={styles.otpRow}
        >
          {Array.from({ length: OTP_CODE_LENGTH }, (_, index) => (
            <View key={index} style={[styles.otpCell, otp[index] ? styles.otpCellFilled : null]}>
              <Txt size={20} weight="700" color={palette.teal}>{otp[index] || ""}</Txt>
            </View>
          ))}
          <TextInput
            ref={otpInputRef}
            value={otp}
            onChangeText={(value) => setOtp(value.replace(/\D/g, "").slice(0, OTP_CODE_LENGTH))}
            keyboardType="number-pad"
            maxLength={OTP_CODE_LENGTH}
            accessibilityLabel={tr("Verification code", "رمز التحقق")}
            style={styles.otpHiddenInput}
          />
        </Pressable>
      </View>
      <Button title={tr("Verify", "تحقق")} onPress={submitOtp} disabled={busy} />
      <View style={authStyles.centerLink}>
        <Txt size={13} color={palette.muted} style={{ textAlign: "center" }}>
          {resendSeconds > 0
            ? tr(`Resend available in ${resendSeconds}s`, `إعادة الإرسال بعد ${resendSeconds} ث`)
            : tr("Resend code", "إعادة إرسال الرمز")}
        </Txt>
      </View>
      <Txt size={12} color={palette.muted} style={{ textAlign: "center" }}>
        {tr(`Code expires in ${Math.floor(otpExpirySeconds / 60)}:${String(otpExpirySeconds % 60).padStart(2, "0")}`, `تنتهي صلاحية الرمز خلال ${Math.floor(otpExpirySeconds / 60)}:${String(otpExpirySeconds % 60).padStart(2, "0")}`)}
      </Txt>
      {resendSeconds === 0 ? (
        <Pressable onPress={resend} style={authStyles.centerLink}>
          <Txt size={14} weight="700" color={palette.green}>
            {tr("Resend code", "إعادة إرسال الرمز")}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  otpField: {
    gap: 10,
  },
  otpRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
    position: "relative",
    minHeight: 56,
  },
  otpCell: {
    width: 48,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.5,
    borderColor: palette.borderOtp,
    backgroundColor: palette.whiteGlass50,
    alignItems: "center",
    justifyContent: "center",
  },
  otpCellFilled: {
    borderColor: palette.green,
    backgroundColor: palette.white,
  },
  otpHiddenInput: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    opacity: 0,
  },
});
