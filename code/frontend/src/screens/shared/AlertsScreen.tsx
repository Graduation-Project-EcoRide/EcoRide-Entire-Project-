import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Card, Chip, Notice, PageScroll, Txt } from "../../components/primitives";
import { AppIcon } from "../../components/shared";
import { notificationIcon, notificationTarget, notificationText, type AppNotification } from "../../notifications/describe";
import { useNotifications } from "../../notifications/NotificationsContext";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { routes } from "../../navigation/routes";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useAccent, useSession } from "../../state/SessionContext";
import type { TabTarget } from "../../types";

export function AlertsScreen() {
  const { tr, rtl } = useLocale();
  const { go, tabTo } = useNavigation();
  const { setSelectedBookingId, setDriverRideId, setChatBookingId } = useAppState();
  const { isDriver } = useSession();
  const accent = useAccent();
  const { items, markAllRead } = useNotifications();

  // The "new" markers stay while the list is open; everything counts as read once the user leaves it.
  useEffect(() => markAllRead, [markAllRead]);

  const open = (item: AppNotification) => {
    const target = notificationTarget(item.type, item.params, isDriver);
    if (target === null) tabTo(isDriver ? "driverHome" : "home");
    else {
      if (target.bookingId !== undefined) (target.screen === "conversation" ? setChatBookingId : setSelectedBookingId)(target.bookingId);
      if (target.rideId !== undefined) setDriverRideId(target.rideId);
      if (routes[target.screen].kind === "tab") tabTo(target.screen as TabTarget);
      else go(target.screen);
    }
  };

  return (
    <PageScroll>
      <Notice>{tr("This list shows the notifications that arrived since you opened the app.", "تعرض هذه القائمة الإشعارات التي وصلت منذ فتح التطبيق.")}</Notice>
      {items.length === 0 ? (
        <Card style={styles.emptyCard}>
          <View style={[styles.alertIcon, { backgroundColor: accent.soft }]}><AppIcon name="notifications-outline" color="accent" /></View>
          <Txt size={17} weight="700">{tr("No notifications yet", "لا توجد إشعارات بعد")}</Txt>
          <Txt size={13} color={palette.muted} style={{ textAlign: "center" }}>
            {tr("Updates about your rides, wallet and account appear here while the app is open.", "تظهر هنا التحديثات عن رحلاتك ومحفظتك وحسابك أثناء فتح التطبيق.")}
          </Txt>
        </Card>
      ) : (
        items.map((item) => (
          <Card key={item.id} onPress={() => open(item)}>
            <View style={[styles.alertRow, rtl && { flexDirection: "row-reverse" }]}>
              <View style={[styles.alertIcon, { backgroundColor: accent.soft }]}><AppIcon name={notificationIcon(item.type)} color="accent" /></View>
              <View style={{ flex: 1, gap: 4 }}>
                <Txt size={14} weight="700">{notificationText(item, tr)}</Txt>
                {item.read ? null : <Chip label={tr("New", "جديد")} tone="amber" />}
              </View>
              <AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} size={17} />
            </View>
          </Card>
        ))
      )}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  alertRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  alertIcon: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCard: {
    alignItems: "center",
    gap: 10,
    paddingVertical: 28,
  },
});
