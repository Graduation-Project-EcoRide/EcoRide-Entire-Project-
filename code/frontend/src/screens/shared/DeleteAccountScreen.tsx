import { useState } from "react";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { deleteAccount, requestDeletionCode } from "../../api/me";
import { Button, Card, Field, Notice, PageScroll, Txt } from "../../components/primitives";
import { OTP_CODE_LENGTH } from "../../constants";
import { useLocale } from "../../i18n/LocaleContext";
import { useNavigation } from "../../state/NavigationContext";
import { useEndSession } from "../../state/useEndSession";
import { palette } from "../../theme";

/** The refusals that a visit to the Wallet can fix (FR25: withdraw the money first, settle a negative balance). */
const WALLET_REASONS = ["WALLET_NOT_EMPTY", "NEGATIVE_BALANCE"];

/**
 * Delete the account (FR25, UC-ER-23): the password, a code sent to the phone, then the code. Name, phone and photo are
 * removed; rides, ratings and payments stay without them. The server refuses while there are live bookings or rides, a
 * negative balance or money in the wallet. The password and the code stay in this screen only.
 */
export function DeleteAccountScreen() {
  const { tr } = useLocale();
  const { go, showNotice, clearNotice } = useNavigation();
  const endSession = useEndSession();
  const [step, setStep] = useState<"password" | "code">("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [walletBlocks, setWalletBlocks] = useState(false);

  const fail = (error: unknown) => {
    setWalletBlocks(error instanceof ApiError && WALLET_REASONS.includes(error.code));
    showNotice(errorMessage(error, tr));
  };

  const sendCode = async () => {
    if (password.length === 0) {
      showNotice(tr("Enter your password.", "أدخل كلمة المرور."));
      return;
    }
    setBusy(true);
    try {
      await requestDeletionCode(password);
      setWalletBlocks(false);
      clearNotice();
      setStep("code");
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (code.length !== OTP_CODE_LENGTH) {
      showNotice(tr("Enter the 5-digit code.", "أدخل الرمز المكوّن من 5 أرقام."));
      return;
    }
    setBusy(true);
    try {
      await deleteAccount(code);
      endSession();
      showNotice(tr("Your account was deleted.", "تم حذف حسابك."));
    } catch (error) {
      setBusy(false);
      fail(error);
    }
  };

  return (
    <PageScroll>
      <Notice>
        {tr(
          "Deleting your account removes your name, phone number and photo. Your rides, ratings and payments stay in the records without your personal data. This cannot be undone.",
          "يؤدي حذف حسابك إلى إزالة اسمك ورقم هاتفك وصورتك. تبقى رحلاتك وتقييماتك ومدفوعاتك في السجلات دون بياناتك الشخصية. لا يمكن التراجع عن ذلك.",
        )}
      </Notice>
      <Card>
        {step === "password" ? (
          <>
            <Field
              label={tr("Password", "كلمة المرور")}
              secureTextEntry
              textContentType="password"
              autoComplete="current-password"
              value={password}
              onChangeText={setPassword}
            />
            <Button title={tr("Send code", "إرسال الرمز")} onPress={sendCode} disabled={busy} />
          </>
        ) : (
          <>
            <Txt size={13} color={palette.muted}>{tr("We sent a 5-digit code to your phone.", "أرسلنا رمزاً من 5 أرقام إلى هاتفك.")}</Txt>
            <Field
              label={tr("Verification code", "رمز التحقق")}
              keyboardType="number-pad"
              maxLength={OTP_CODE_LENGTH}
              value={code}
              onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, OTP_CODE_LENGTH))}
            />
            <Button title={tr("Delete my account", "حذف حسابي")} onPress={confirm} disabled={busy} />
          </>
        )}
      </Card>
      {walletBlocks ? <Button title={tr("Open wallet", "فتح المحفظة")} secondary onPress={() => go("wallet")} /> : null}
    </PageScroll>
  );
}
