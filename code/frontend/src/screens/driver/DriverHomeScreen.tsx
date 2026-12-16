import { Pressable, StyleSheet, View } from "react-native";
import {
  Button,
  Card,
  Chip,
  Notice,
  PageScroll,
  RouteLine,
  SectionTitle,
  Txt,
} from "../../components/primitives";
import { AppIcon, InfoRow, WalletCard } from "../../components/shared";
import { shared } from "../../components/sharedStyles";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney } from "../../api/format";
import { rideStatusLabel, useUpcomingRides } from "../../driver/rides";
import { DriverStatusBanner } from "../../driver/DriverStatusBanner";
import { useWallet } from "../../wallet/useWallet";
import { MaintenanceBanner } from "../../notifications/MaintenanceBanner";
import { palette, radius } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";

/**
 * Driver home (docs/DRIVER_UI_PLAN.md): the ride in progress (when there is one), the available balance, the Create ride
 * action and the upcoming rides. Ratings are given after the trip and from the Activity tab, not here.
 */
export function DriverHomeScreen() {
  const { rtl, tr } = useLocale();
  const { go, tabTo } = useNavigation();
  const { setDriverRideId, setRidePlanFor } = useAppState();
  const { rides, error } = useUpcomingRides();
  const { wallet } = useWallet();
  const running = rides?.find((ride) => ride.status === "in_progress");
  const row = rtl && { flexDirection: "row-reverse" as const };
  return (
    <PageScroll>
      <MaintenanceBanner />
      <DriverStatusBanner />
      {running?.id !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Ride in progress. Open the active ride", "رحلة جارية. افتح الرحلة الجارية")}
          onPress={() => { setDriverRideId(running.id ?? null); go("activeRide"); }}
          style={({ pressed }) => [styles.activeBanner, row, pressed && styles.pressed]}
        >
          <View style={styles.activeIcon}>
            <AppIcon name="navigate" color={palette.white} size={18} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt size={15} weight="800" color={palette.teal}>{tr("Ride in progress", "رحلة جارية")}</Txt>
            <Txt size={12} color={palette.muted}>{tr("Tap to open the active ride", "اضغط لفتح الرحلة الجارية")}</Txt>
          </View>
          <AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.teal} size={20} />
        </Pressable>
      ) : null}
      <WalletCard>
        <Txt size={12} weight="600" color={palette.onTeal}>{tr("AVAILABLE BALANCE", "الرصيد المتاح")}</Txt>
        <InfoRow>
          <Txt size={29} weight="800" color={palette.white}>{wallet ? formatMoney(wallet.available, tr) : "—"}</Txt>
          <AppIcon name="wallet-outline" color={palette.onTeal} size={24} />
        </InfoRow>
        <Button
          title={tr("Charge account", "شحن المحفظة")}
          secondary
          tone="teal"
          onPress={() => go("wallet")}
          icon={<AppIcon name="add-circle-outline" color={palette.teal} size={18} />}
        />
      </WalletCard>
      {/* the main action: a pill-shaped extended action button (Material 3 extended FAB), not a flat rectangle */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr("Create new ride", "إنشاء رحلة جديدة")}
        onPress={() => {
          setRidePlanFor("offer");
          go("ridePickStart");
        }}
        style={({ pressed }) => [styles.createRide, rtl && { flexDirection: "row-reverse", paddingLeft: 22, paddingRight: 12 }, pressed && styles.pressed]}
      >
        <View style={styles.createIcon}>
          <AppIcon name="add" color={palette.teal} size={30} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={17} weight="800" color={palette.white}>{tr("Create new ride", "إنشاء رحلة جديدة")}</Txt>
          <Txt size={12} color={palette.onTeal}>{tr("Route, time and seats, then publish", "المسار والوقت والمقاعد ثم انشر")}</Txt>
        </View>
        <AppIcon name={rtl ? "arrow-back" : "arrow-forward"} color={palette.white} size={22} />
      </Pressable>
      <SectionTitle title={tr("My rides", "رحلاتي")} action={tr("Manage requests", "إدارة الطلبات")} onAction={() => tabTo("requests")} />
      {error && rides === null ? <Notice>{errorMessage(error, tr)}</Notice> : null}
      {rides?.length === 0 ? <Txt size={13} color={palette.muted}>{tr("You have no upcoming rides. Create one above.", "ليس لديك رحلات قادمة. أنشئ رحلة من الأعلى.")}</Txt> : null}
      {(rides ?? []).map((ride) => (
        <Card key={ride.id} style={styles.driverRideCard}>
          <View style={[shared.rideTop, rtl && { flexDirection: "row-reverse" }]}>
            <Chip label={rideStatusLabel(ride.status ?? "available", tr)} tone={ride.status === "full" ? "amber" : "teal"} />
            <Txt size={13} weight="700" color={palette.teal}>{ride.departureAt ? formatDateTime(ride.departureAt, rtl) : ""}</Txt>
          </View>
          <RouteLine from={ride.startAddress ?? ""} to={ride.endAddress ?? ""} />
          <InfoRow>
            <Txt size={12} color={palette.muted}>{tr(`${ride.seatsAvailable} of ${ride.seatsTotal} seats free`, `${ride.seatsAvailable} من ${ride.seatsTotal} مقاعد شاغرة`)}</Txt>
            <Button title={tr("Open", "فتح")} compact secondary tone="teal" onPress={() => { setDriverRideId(ride.id ?? null); go("driverRide"); }} />
          </InfoRow>
        </Card>
      ))}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  driverRideCard: {
    borderLeftWidth: 4,
    borderLeftColor: palette.teal,
  },
  createRide: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 12,
    // the circle side is tighter; swapped in Arabic (the layouts flip by row-reverse, not by direction)
    paddingLeft: 12,
    paddingRight: 22,
    borderRadius: radius.pill,
    backgroundColor: palette.teal,
    shadowColor: palette.shadowGreen,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  createIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: palette.white,
    alignItems: "center",
    justifyContent: "center",
  },
  activeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: radius.medium,
    backgroundColor: palette.tealSoft,
    borderWidth: 1,
    borderColor: palette.teal,
  },
  activeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.teal,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
