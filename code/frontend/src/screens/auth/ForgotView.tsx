import { useState } from "react";
import { View } from "react-native";
import { Button, Field, Notice } from "../../components/primitives";
import { forgotPassword, resetPassword } from "../../api/auth";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { normalizeJordanMobile, validatePhone, validateResetPassword } from "../../validation";
import { authStyles } from "./authStyles";
import { isResendTooSoon, PHONE_PLACEHOLDER, retryAfter } from "./authShared";

export function ForgotView() {
  const { tr } = useLocale();
  const { go, replaceWith, showNotice } = useNavigation();
  const { phone, setPhone } = useSession();
  const {
    otp, setOtp, setOtpPurpose, setOtpResendSeconds, resetStage, setResetStage, newPassword, setNewPassword,
    confirmPassword, setConfirmPassword,
  } = useAppState();
  const [busy, setBusy] = useState(false);

  const toOtp = (resendSeconds: number, message = "") => {
    setOtpPurpose("forgot");
    setOtp("");
    setOtpResendSeconds(resendSeconds);
    go("otp", message);
  };

  const sendCode = async () => {
    const mobile = normalizeJordanMobile(phone);
    if (!mobile || !validatePhone(phone).ok) {
      showNotice(tr("Enter a valid Jordanian mobile number.", "أدخل رقم هاتف أردني صحيحاً."));
      return;
    }
    setBusy(true);
    try {
      toOtp(await forgotPassword(mobile));
    } catch (error) {
      if (isResendTooSoon(error)) toOtp(retryAfter(error), errorMessage(error, tr));
      else showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!validateResetPassword({ newPassword, confirmPassword }).ok) {
      showNotice(
        tr(
          "Use 8 to 64 characters with at least one letter and one digit, and make both fields match.",
          "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل، وتأكد من تطابق الحقلين.",
        ),
      );
      return;
    }
    const clear = () => {
      setResetStage(0);
      setNewPassword("");
      setConfirmPassword("");
    };
    setBusy(true);
    try {
      await resetPassword(normalizeJordanMobile(phone) ?? phone, otp, newPassword);
      clear();
      setOtp("");
      replaceWith("login", tr("Your password was changed. Log in with the new password.", "تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة."));
    } catch (error) {
      if (error instanceof ApiError && (error.code === "OTP_INVALID_OR_EXPIRED" || error.code === "OTP_TOO_MANY_ATTEMPTS")) {
        // Back to the code step: the phone step stays behind it, so Back still works as before.
        setResetStage(0);
        setOtp("");
        go("otp", errorMessage(error, tr));
      } else {
        showNotice(errorMessage(error, tr));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={authStyles.authForm}>
      {resetStage === 0 ? (
        <>
          <Field
            label={tr("Phone number", "رقم الهاتف")}
            placeholder={PHONE_PLACEHOLDER}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
          />
          <Button title={tr("Continue", "متابعة")} onPress={sendCode} disabled={busy} />
        </>
      ) : (
        <>
          <Field
            label={tr("New password", "كلمة المرور الجديدة")}
            placeholder={tr("8+ characters, a letter and a digit", "8 أحرف على الأقل، حرف ورقم")}
            secureTextEntry
            textContentType="newPassword"
            autoComplete="new-password"
            value={newPassword}
            onChangeText={setNewPassword}
          />
          <Field
            label={tr("Confirm new password", "تأكيد كلمة المرور الجديدة")}
            placeholder={tr("Re-enter new password", "أعد إدخال كلمة المرور")}
            secureTextEntry
            textContentType="newPassword"
            autoComplete="new-password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />
          <Notice>{tr("Use 8 to 64 characters with at least one letter and one digit.", "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل.")}</Notice>
          <Button title={tr("Save new password", "حفظ كلمة المرور")} onPress={save} disabled={busy} />
        </>
      )}
    </View>
  );
}
