import { useState } from "react";
import { withTokenRotation } from "../../api/client";
import { changePassword } from "../../api/me";
import { errorMessage } from "../../api/errors";
import { Button, Card, Field, Notice, PageScroll } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import { validateChangePassword } from "../../validation";

/**
 * Change the password while signed in (F51, decision D3): the current password and a new one. The server ends every
 * other session and answers with a new token for this device. The three fields stay in this screen only: a
 * password is never kept in the app state.
 */
export function ChangePasswordScreen() {
  const { tr } = useLocale();
  const { back, showNotice } = useNavigation();
  const { replaceToken } = useSession();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const check = validateChangePassword({ currentPassword, newPassword, confirmPassword });
    if (!check.ok) {
      showNotice(
        check.reason === "current"
          ? tr("Enter your current password.", "أدخل كلمة المرور الحالية.")
          : check.reason === "new"
            ? tr("Use 8 to 64 characters with at least one letter and one digit.", "استخدم من 8 إلى 64 حرفاً تحتوي على حرف ورقم على الأقل.")
            : tr("The new passwords do not match.", "كلمتا المرور الجديدتان غير متطابقتين."),
      );
      return;
    }
    setBusy(true);
    try {
      // The server closes this device's socket and revokes the old token before it answers: see withTokenRotation.
      await withTokenRotation(async () => replaceToken(await changePassword(currentPassword, newPassword)));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      back();
      showNotice(tr("Password changed. Your other devices were logged out.", "تم تغيير كلمة المرور. تم تسجيل خروج أجهزتك الأخرى."));
    } catch (error) {
      showNotice(errorMessage(error, tr));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageScroll>
      <Card>
        <Field
          label={tr("Current password", "كلمة المرور الحالية")}
          secureTextEntry
          textContentType="password"
          autoComplete="current-password"
          value={currentPassword}
          onChangeText={setCurrentPassword}
        />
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
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
        />
        <Button title={tr("Save new password", "حفظ كلمة المرور")} onPress={save} disabled={busy} />
      </Card>
      <Notice>{tr("Saving logs you out on your other devices. This device stays signed in.", "سيؤدي الحفظ إلى تسجيل خروجك على أجهزتك الأخرى. يبقى هذا الجهاز مسجّلاً.")}</Notice>
    </PageScroll>
  );
}
