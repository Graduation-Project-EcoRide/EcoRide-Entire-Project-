import { useState } from "react";
import { View } from "react-native";
import { Button, Field } from "../../components/primitives";
import { register } from "../../api/auth";
import { errorMessage } from "../../api/errors";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { normalizeJordanMobile, validateSignup } from "../../validation";
import { authStyles } from "./authStyles";
import { isResendTooSoon, PHONE_PLACEHOLDER, retryAfter } from "./authShared";

export function SignupView() {
  const { tr } = useLocale();
  const { go, showNotice, clearNotice } = useNavigation();
  const { phone, setPhone } = useSession();
  const { fullName, setFullName, password, setPassword, setOtp, setOtpPurpose, setOtpResendSeconds } = useAppState();
  const [busy, setBusy] = useState(false);

  const toOtp = (resendSeconds: number, message = "") => {
    setOtpPurpose("signup");
    setOtp("");
    setOtpResendSeconds(resendSeconds);
    if (message) go("otp", message);
    else {
      clearNotice();
      go("otp");
    }
  };

  const submit = async () => {
    const mobile = normalizeJordanMobile(phone);
    if (!mobile || !validateSignup({ fullName, phone, password }).ok) {
      showNotice(
        tr(
          "Enter your name, a Jordanian mobile number, and a password of 8 to 64 characters with at least one letter and one digit.",
          "أدخل اسمك ورقم هاتف أردني وكلمة مرور من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل.",
        ),
      );
      return;
    }
    setBusy(true);
    try {
      toOtp(await register(fullName.trim(), mobile, password));
    } catch (error) {
      // A code sent less than a minute ago is still valid: verify it instead of waiting.
      if (isResendTooSoon(error)) toOtp(retryAfter(error), errorMessage(error, tr));
      else showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={authStyles.authForm}>
      <Field
        label={tr("Full name", "الاسم الكامل")}
        placeholder={tr("Your name", "اسمك")}
        value={fullName}
        onChangeText={setFullName}
        autoComplete="name"
      />
      <Field
        label={tr("Phone number", "رقم الهاتف")}
        placeholder={PHONE_PLACEHOLDER}
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />
      <Field
        label={tr("Password", "كلمة المرور")}
        placeholder={tr("8+ characters, a letter and a digit", "8 أحرف على الأقل، حرف ورقم")}
        secureTextEntry
        textContentType="newPassword"
        autoComplete="new-password"
        value={password}
        onChangeText={setPassword}
      />
      <Button title={tr("Continue", "متابعة")} onPress={submit} disabled={busy} />
    </View>
  );
}
