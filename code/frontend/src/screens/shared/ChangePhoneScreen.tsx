import { useState } from "react";
import { Pressable } from "react-native";
import { withTokenRotation } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { confirmPhoneChange, requestPhoneChange } from "../../api/me";
import { Button, Card, Field, Notice, PageScroll, Txt } from "../../components/primitives";
import { OTP_CODE_LENGTH, OTP_RESEND_SECONDS } from "../../constants";
import { useOtpTimer } from "../../hooks";
import { useLocale } from "../../i18n/LocaleContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import { palette } from "../../theme";
import { normalizeJordanMobile, validatePhone } from "../../validation";
import { PHONE_PLACEHOLDER } from "../auth/authShared";

/**
 * Change the phone number (FR25, UC-ER-07 4a): the new number and the password, a code sent to the NEW number, then the
 * code. The server ends every other session and answers with a new session for this device. The password and the code
 * stay in this screen only.
 */
export function ChangePhoneScreen() {
  const { tr } = useLocale();
  const { back, showNotice, clearNotice } = useNavigation();
  const { signIn } = useSession();
  const [step, setStep] = useState<"details" | "code">("details");
  const [newPhone, setNewPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [resendStart, setResendStart] = useState(OTP_RESEND_SECONDS);
  const [busy, setBusy] = useState(false);
  const timer = useOtpTimer(step === "code", resendStart);
  const mobile = normalizeJordanMobile(newPhone);

  const sendCode = async () => {
    if (!mobile || !validatePhone(newPhone).ok || password.length === 0) {
      showNotice(tr("Enter the new Jordanian mobile number and your password.", "أدخل رقم الهاتف الأردني الجديد وكلمة المرور."));
      return;
    }
    setBusy(true);
    try {
      const wait = await requestPhoneChange(mobile, password);
      setResendStart(wait ?? OTP_RESEND_SECONDS);
      if (step === "code") timer.restart(wait ?? OTP_RESEND_SECONDS);
      setStep("code");
      clearNotice();
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!mobile) return;
    if (code.length !== OTP_CODE_LENGTH) {
      showNotice(tr("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."));
      return;
    }
    setBusy(true);
    try {
      // The server closes this device's socket and revokes the old token before it answers: see withTokenRotation.
      await withTokenRotation(async () => signIn(await confirmPhoneChange(mobile, code)));
      setPassword("");
      setCode("");
      back();
      showNotice(tr("Phone number changed. Your other devices were logged out.", "تم تغيير رقم الهاتف. تم تسجيل خروج أجهزتك الأخرى."));
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageScroll>
      {step === "details" ? (
        <Card>
          <Field
            label={tr("New phone number", "رقم الهاتف الجديد")}
            placeholder={PHONE_PLACEHOLDER}
            keyboardType="phone-pad"
            value={newPhone}
            onChangeText={setNewPhone}
          />
          <Field
            label={tr("Password", "كلمة المرور")}
            secureTextEntry
            textContentType="password"
            autoComplete="current-password"
            value={password}
            onChangeText={setPassword}
          />
          <Button title={tr("Send code", "إرسال الرمز")} onPress={sendCode} disabled={busy} />
        </Card>
      ) : (
        <Card>
          <Txt size={13} color={palette.muted}>
            {tr(`We sent a 5-digit code to ${mobile ?? newPhone}.`, `أرسلنا رمزاً من 5 أرقام إلى ${mobile ?? newPhone}.`)}
          </Txt>
          <Field
            label={tr("Verification code", "رمز التحقق")}
            keyboardType="number-pad"
            maxLength={OTP_CODE_LENGTH}
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, OTP_CODE_LENGTH))}
          />
          <Button title={tr("Confirm new number", "تأكيد الرقم الجديد")} onPress={confirm} disabled={busy} />
          {timer.resendSeconds > 0 ? (
            <Txt size={13} color={palette.muted} style={{ textAlign: "center" }}>
              {tr(`Resend available in ${timer.resendSeconds}s`, `إعادة الإرسال بعد ${timer.resendSeconds} ث`)}
            </Txt>
          ) : (
            <Pressable accessibilityRole="button" onPress={sendCode} disabled={busy} style={{ alignItems: "center", minHeight: 40, justifyContent: "center" }}>
              <Txt size={14} weight="700" color="accent">{tr("Resend code", "إعادة إرسال الرمز")}</Txt>
            </Pressable>
          )}
        </Card>
      )}
      <Notice>{tr("The code goes to the new number. After the change, your other devices are logged out.", "يُرسل الرمز إلى الرقم الجديد. بعد التغيير يتم تسجيل خروج أجهزتك الأخرى.")}</Notice>
    </PageScroll>
  );
}
