import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { setMode } from "../../api/me";
import { listUpcomingRides } from "../../api/rides";
import { Button, Card, PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { AppIcon, PersonRow, SettingRow } from "../../components/shared";
import { UserPhoto } from "../../components/UserPhoto";
import { palette, radius } from "../../theme";
import { useToggleLanguage } from "../../hooks";
import { useLocationPermission } from "../../places/location";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { getInitials } from "../../utils";

export function SettingsScreen() {
  const { tr, rtl } = useLocale();
  const { go, replaceWith, showNotice } = useNavigation();
  const location = useLocationPermission();
  const { me, userName, phone, isDriver, setIsDriver, setUser, photoVersion } = useSession();
  const { setShowLogoutConfirm } = useAppState();
  const toggleLanguage = useToggleLanguage();

  // The role switch exists for an approved (or suspended) driver; the backend keeps the mode (UC-ER-02) and refuses the rest.
  const canSwitchRole = me?.driver?.status === "approved" || me?.driver?.status === "suspended";

  // The row follows the driver's status (FR01): apply, wait, apply again, or open the driver profile.
  const driverStatus = me?.driver?.status;
  const driverRow =
    driverStatus === "pending"
      ? { title: tr("Driver application", "طلب السائق"), detail: tr("Waiting for review", "بانتظار المراجعة") }
      : driverStatus === "approved"
        ? { title: tr("Driver profile", "ملف السائق"), detail: tr("Approved driver", "سائق معتمد") }
        : driverStatus === "suspended"
          ? { title: tr("Driver profile", "ملف السائق"), detail: tr("Suspended: send renewed documents", "موقوف: أرسل الوثائق المجددة") }
          : driverStatus === "rejected"
            ? { title: tr("Apply to drive", "التقديم كسائق"), detail: tr("Rejected: you can apply again", "مرفوض: يمكنك التقديم مجدداً") }
            : { title: tr("Apply to drive", "التقديم كسائق"), detail: tr("Vehicle and document details", "بيانات المركبة والوثائق") };

  // Switching away from Driver while a ride is in progress asks first: the ride goes on, but its screen is hidden until the driver switches back.
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const toggleDriver = async (confirmed = false) => {
    try {
      if (isDriver && !confirmed) {
        const rides = await listUpcomingRides().catch(() => []);
        if (rides.some((ride) => ride.status === "in_progress")) {
          setConfirmSwitch(true);
          return;
        }
      }
      setConfirmSwitch(false);
      const user = await setMode(isDriver ? "passenger" : "driver");
      setUser(user);
      setIsDriver(user.lastMode === "driver");
      replaceWith(user.lastMode === "driver" ? "driverHome" : "home");
    } catch (error) {
      if (error instanceof ApiError && error.code === "DRIVER_NOT_APPROVED") go("driverApply", errorMessage(error, tr));
      else showNotice(errorMessage(error, tr));
    }
  };

  return (
    <PageScroll>
      <View>
        <Txt size={24} weight="800" color="accent">{tr("Settings", "الإعدادات")}</Txt>
        <Txt size={14} color={palette.muted}>{tr("Account, language, and role", "الحساب واللغة والدور")}</Txt>
      </View>
      <Card onPress={() => go("profile")}>
        <PersonRow avatar={<UserPhoto photoUrl={me?.photoUrl} initials={getInitials(userName, 2)} size={52} version={photoVersion} />} trailing={<AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} />}>
          <Txt size={17} weight="800">{userName}</Txt>
          <Txt size={13} color={palette.muted}>{phone}</Txt>
        </PersonRow>
      </Card>
      <SectionTitle title={tr("Preferences", "التفضيلات")} />
      <SettingRow
        icon="language-outline"
        title={tr("Language", "اللغة")}
        detail={rtl ? "العربية · RTL" : "English · LTR"}
        onPress={toggleLanguage}
      />
      {canSwitchRole ? (
        <SettingRow
          icon="swap-horizontal-outline"
          title={tr("Switch role", "تبديل الدور")}
          detail={isDriver ? tr("Driver", "سائق") : tr("Passenger", "راكب")}
          onPress={() => void toggleDriver()}
        />
      ) : null}
      {confirmSwitch ? (
        <Card>
          <Txt size={14} weight="700">{tr("A ride is in progress", "هناك رحلة جارية")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("The ride continues, but you will not see it until you switch back to Driver. Switch anyway?", "الرحلة مستمرة، لكنك لن تراها حتى تعود إلى وضع السائق. هل تريد التبديل؟")}</Txt>
          <Button title={tr("Switch anyway", "بدّل على أي حال")} onPress={() => void toggleDriver(true)} />
          <Button title={tr("Stay as Driver", "البقاء كسائق")} secondary onPress={() => setConfirmSwitch(false)} />
        </Card>
      ) : null}
      <SettingRow icon="car-sport-outline" title={driverRow.title} detail={driverRow.detail} onPress={() => go("driverApply")} />
      <SettingRow
        icon="wallet-outline"
        title={tr("Wallet", "المحفظة")}
        detail={tr("Balance and activity", "الرصيد والنشاط")}
        onPress={() => go("wallet")}
      />
      {/* past rides are the Activity tab, for both roles */}
      <SettingRow
        icon="notifications-outline"
        title={tr("Notifications", "الإشعارات")}
        detail={tr("Updates about your rides and wallet", "تحديثات عن رحلاتك ومحفظتك")}
        onPress={() => go("alerts")}
      />
      <SettingRow
        icon="location-outline"
        title={tr("Location services", "خدمات الموقع")}
        detail={
          location.state === "granted"
            ? tr("Allowed · tap to change in the phone settings", "مسموح · اضغط للتغيير من إعدادات الهاتف")
            : location.state === "denied"
              ? tr("Blocked · tap to open the phone settings", "محظور · اضغط لفتح إعدادات الهاتف")
              : tr("Not asked yet · tap to allow", "لم يُطلب بعد · اضغط للسماح")
        }
        onPress={() => void location.act()}
      />
      <SettingRow
        icon="lock-closed-outline"
        title={tr("Password & security", "كلمة المرور والأمان")}
        detail={tr("Password, devices and account deletion", "كلمة المرور والأجهزة وحذف الحساب")}
        onPress={() => go("security")}
      />
      <SettingRow
        icon="help-circle-outline"
        title={tr("Help & support", "المساعدة والدعم")}
        detail={tr("Send a support request", "إرسال طلب دعم")}
        onPress={() => go("support")}
      />
      <View style={styles.logoutSection}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Log out", "تسجيل الخروج")}
          onPress={() => setShowLogoutConfirm(true)}
          style={[styles.logoutButton, rtl && { flexDirection: "row-reverse" }]}
        >
          <View style={styles.logoutIcon}>
            <AppIcon name="log-out-outline" color={palette.danger} />
          </View>
          <Txt size={15} weight="700" color={palette.danger}>
            {tr("Log out", "تسجيل الخروج")}
          </Txt>
        </Pressable>
      </View>
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  logoutSection: {
    marginTop: 8,
  },
  logoutButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 13,
    borderRadius: radius.medium,
    backgroundColor: palette.dangerSoft,
    borderWidth: 1,
    borderColor: palette.dangerLine,
  },
  logoutIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.white,
    alignItems: "center",
    justifyContent: "center",
  },
});
