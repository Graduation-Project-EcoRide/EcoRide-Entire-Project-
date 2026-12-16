import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button, Field, Txt } from "../../components/primitives";
import { login as loginRequest, resendOtp } from "../../api/auth";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { normalizeJordanMobile, validateLogin } from "../../validation";
import { authStyles } from "./authStyles";
import { PHONE_PLACEHOLDER, retryAfter } from "./authShared";

export function LoginView() {
  const { tr } = useLocale();
  const { go, replaceWith, showNotice } = useNavigation();
  const { phone, setPhone, signIn } = useSession();
  const { password, setPassword, setResetStage, setOtp, setOtpPurpose, setOtpResendSeconds } = useAppState();
  const [busy, setBusy] = useState(false);

  // After 5 failed attempts the backend locks sign-in until a code sent to the phone is verified (NFR03).
  const startUnlock = async (mobile: string) => {
    setOtpPurpose("unlock");
    setOtp("");
    const locked = errorMessage(new ApiError(423, "LOGIN_LOCKED", null), tr);
    try {
      setOtpResendSeconds(await resendOtp(mobile, "login_unlock"));
      go("otp", locked);
    } catch (error) {
      setOtpResendSeconds(retryAfter(error));
      go("otp", `${locked} ${errorMessage(error, tr)}`);
    }
  };

  const login = async () => {
    const mobile = normalizeJordanMobile(phone);
    if (!mobile || !validateLogin({ phone, password }).ok) {
      showNotice(tr("Enter your Jordanian mobile number and your password.", "أدخل رقم هاتفك الأردني وكلمة المرور."));
      return;
    }
    setBusy(true);
    try {
      const session = await loginRequest(mobile, password);
      setPassword("");
      await signIn(session);
      replaceWith(session.user.lastMode === "driver" ? "driverHome" : "home");
    } catch (error) {
      if (error instanceof ApiError && error.code === "LOGIN_LOCKED") {
        setPassword("");
        await startUnlock(mobile);
      } else if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") {
        const left = (error.details as { attemptsLeft?: number } | null)?.attemptsLeft;
        showNotice(
          errorMessage(error, tr) +
            (typeof left === "number" ? " " + tr(`Attempts left before sign-in is locked: ${left}.`, `المحاولات المتبقية قبل قفل تسجيل الدخول: ${left}.`) : ""),
        );
      } else {
        showNotice(errorMessage(error, tr));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={authStyles.authForm}>
      <Field
        label={tr("Phone number", "رقم الهاتف")}
        placeholder={PHONE_PLACEHOLDER}
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
        textContentType="telephoneNumber"
      />
      <Field
        label={tr("Password", "كلمة المرور")}
        placeholder="••••••••"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        textContentType="password"
        autoComplete="current-password"
      />
      <Button title={tr("Login", "تسجيل الدخول")} onPress={login} disabled={busy} />
      <Pressable
        onPress={() => {
          setResetStage(0);
          go("forgot");
        }}
        style={authStyles.centerLink}
      >
        <Txt size={14} weight="600" color={palette.teal}>
          {tr("Forgot password?", "هل نسيت كلمة المرور؟")}
        </Txt>
      </Pressable>
      <Pressable onPress={() => go("signup")} style={authStyles.centerLink}>
        <Txt size={15} weight="700" color={palette.text}>
          {tr("Sign up", "إنشاء حساب")}
        </Txt>
      </Pressable>
    </View>
  );
}
