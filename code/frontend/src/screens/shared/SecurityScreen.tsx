import { useState } from "react";
import { View } from "react-native";
import { errorMessage } from "../../api/errors";
import { logoutEverywhere } from "../../api/me";
import { Button, Card, Notice, PageScroll, Txt } from "../../components/primitives";
import { SettingRow } from "../../components/shared";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useNavigation } from "../../state/NavigationContext";
import { useEndSession } from "../../state/useEndSession";

export function SecurityScreen() {
  const { tr } = useLocale();
  const { go, showNotice } = useNavigation();
  const endSession = useEndSession();
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const logoutAll = async () => {
    setBusy(true);
    try {
      await logoutEverywhere();
      endSession();
      showNotice(tr("You were logged out on all devices.", "تم تسجيل خروجك على جميع الأجهزة."));
    } catch (error) {
      setBusy(false);
      showNotice(errorMessage(error, tr));
    }
  };

  return (
    <PageScroll>
      <Card>
        <SettingRow
          icon="lock-closed-outline"
          title={tr("Change password", "تغيير كلمة المرور")}
          detail={tr("Use your current password", "باستخدام كلمة المرور الحالية")}
          onPress={() => go("changePassword")}
        />
        <SettingRow
          icon="phone-portrait-outline"
          title={tr("Log out on all devices", "تسجيل الخروج على جميع الأجهزة")}
          detail={tr("End every session of this account", "إنهاء كل جلسات هذا الحساب")}
          onPress={() => setConfirmingAll(true)}
        />
        <SettingRow
          icon="trash-outline"
          title={tr("Delete account", "حذف الحساب")}
          detail={tr("Remove your account and personal data", "إزالة حسابك وبياناتك الشخصية")}
          onPress={() => go("deleteAccount")}
        />
      </Card>
      {confirmingAll ? (
        <Card>
          <Txt size={15} weight="800" color="accent">{tr("Log out on all devices?", "تسجيل الخروج على جميع الأجهزة؟")}</Txt>
          <Txt size={13} color={palette.muted}>
            {tr("Every device signed in to this account, including this one, will need to log in again.", "ستحتاج كل الأجهزة المسجّلة في هذا الحساب، ومنها هذا الجهاز، إلى تسجيل الدخول من جديد.")}
          </Txt>
          <View style={{ gap: 10 }}>
            <Button title={tr("Log out everywhere", "تسجيل الخروج من الجميع")} onPress={logoutAll} disabled={busy} />
            <Button title={tr("Cancel", "إلغاء")} secondary onPress={() => setConfirmingAll(false)} disabled={busy} />
          </View>
        </Card>
      ) : null}
      <Notice>{tr("Never share your password or verification code with anyone, including EcoRide staff.", "لا تشارك كلمة المرور أو رمز التحقق مع أي شخص، بمن فيهم موظفو EcoRide.")}</Notice>
    </PageScroll>
  );
}
