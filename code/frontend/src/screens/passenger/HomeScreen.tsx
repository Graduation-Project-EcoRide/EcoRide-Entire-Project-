import { Pressable, StyleSheet, View } from "react-native";
import { Button, Card, Notice, PageScroll, RouteLine, SectionTitle, Txt } from "../../components/primitives";
import { AppIcon, InfoRow, WalletCard } from "../../components/shared";
import { shared } from "../../components/sharedStyles";
import { listMyBookings, type Booking } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { BookingChip, PersonLine } from "../../bookings";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { palette, radius } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useNavigation } from "../../state/NavigationContext";
import { formatDateTime, formatMoney } from "../../api/format";
import { useWallet } from "../../wallet/useWallet";
import { MaintenanceBanner } from "../../notifications/MaintenanceBanner";

/** The passenger is on this trip right now: the ride has started and the booking is accepted or on board. */
const onTrip = (booking: Booking) => booking.ride.status === "in_progress" && (booking.status === "accepted" || booking.status === "on_board");

/**
 * Passenger home (docs/Archive/PASSENGER_UI_PLAN.md), the driver's layout in the passenger's green: the available balance, the Find a ride
 * action, then My bookings. The booking of a trip under way stands out and its Open goes to the trip map; the others open the
 * Booking. Ratings and past trips are in the Activity tab, conversations in the Messages tab.
 */
export function HomeScreen() {
  const { rtl, tr } = useLocale();
  const { go } = useNavigation();
  const { setSelectedBookingId } = useAppState();
  const { wallet } = useWallet();
  const bookings = useServerData(() => listMyBookings("active"), { events: ["booking:updated", "ride:updated"], notifications: /^(BOOKING_|RIDE_|PASSENGER_REMOVED|FARE_|DROPPED_OFF)/ });
  const open = (booking: Booking) => {
    setSelectedBookingId(booking.id);
    go(onTrip(booking) ? "map" : "booking");
  };
  return (
    <PageScroll>
      <MaintenanceBanner />
      <WalletCard>
        <InfoRow>
          <View style={{ flex: 1 }}>
            <Txt size={12} weight="600" color={palette.onGreen}>
              {tr("AVAILABLE BALANCE", "الرصيد المتاح")}
            </Txt>
            <Txt size={27} weight="800" color={palette.white}>
              {wallet ? formatMoney(wallet.available, tr) : "—"}
            </Txt>
          </View>
          <View style={styles.walletIcon}>
            <AppIcon name="wallet-outline" color={palette.green} size={21} />
          </View>
        </InfoRow>
        <Button
          title={tr("Charge account", "شحن المحفظة")}
          secondary
          onPress={() => go("wallet")}
          icon={<AppIcon name="add-circle-outline" color={palette.green} size={18} />}
        />
      </WalletCard>
      {/* the main action, the driver's Create ride button in the passenger's green: a pill (Material 3 extended FAB) */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr("Find a ride", "ابحث عن رحلة")}
        onPress={() => go("searchPickUp")}
        style={({ pressed }) => [styles.findRide, rtl && { flexDirection: "row-reverse", paddingLeft: 22, paddingRight: 12 }, pressed && styles.pressed]}
      >
        <View style={styles.findIcon}>
          <AppIcon name="search" color={palette.green} size={26} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={17} weight="800" color={palette.white}>{tr("Find a ride", "ابحث عن رحلة")}</Txt>
          <Txt size={12} color={palette.onGreen}>{tr("Pick-up, drop-off and day", "الانطلاق والوجهة واليوم")}</Txt>
        </View>
        <AppIcon name={rtl ? "arrow-back" : "arrow-forward"} color={palette.white} size={22} />
      </Pressable>
      <SectionTitle title={tr("My bookings", "حجوزاتي")} />
      {bookings.error && bookings.data === null ? <Notice>{errorMessage(bookings.error, tr)}</Notice> : null}
      {bookings.data?.length === 0 ? <Txt size={13} color={palette.muted}>{tr("You have no active bookings. Find a ride above.", "ليس لديك حجوزات نشطة. ابحث عن رحلة من الأعلى.")}</Txt> : null}
      {(bookings.data ?? []).map((booking) => {
        const running = onTrip(booking);
        return (
          <Card key={booking.id} style={[styles.bookingCard, running && styles.runningCard]}>
            <View style={[shared.rideTop, rtl && { flexDirection: "row-reverse" }]}>
              <PersonLine person={booking.ride.driver} trailing={<BookingChip booking={booking} />} />
            </View>
            {booking.ride.departureAt ? <Txt size={13} weight="700" color={palette.green}>{formatDateTime(booking.ride.departureAt, rtl)}</Txt> : null}
            <RouteLine from={booking.pickup.address} to={booking.dropoff.address} />
            <InfoRow>
              <Txt size={12} weight={running ? "700" : "400"} color={running ? palette.green : palette.muted}>
                {running ? tr("Your trip is under way", "رحلتك جارية الآن") : booking.status === "pending" ? tr("Waiting for the driver's answer", "بانتظار رد السائق") : tr("Seat confirmed", "تم تأكيد المقعد")}
              </Txt>
              <Button title={running ? tr("Open the trip", "فتح الرحلة") : tr("Open", "فتح")} compact secondary={!running} onPress={() => open(booking)} />
            </InfoRow>
          </Card>
        );
      })}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  walletIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: palette.mint,
    alignItems: "center",
    justifyContent: "center",
  },
  findRide: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 12,
    // the circle side is tighter; swapped in Arabic (the layouts flip by row-reverse, not by direction)
    paddingLeft: 12,
    paddingRight: 22,
    borderRadius: radius.pill,
    backgroundColor: palette.green,
    shadowColor: palette.shadowGreen,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 6,
  },
  findIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: palette.white,
    alignItems: "center",
    justifyContent: "center",
  },
  bookingCard: {
    borderLeftWidth: 4,
    borderLeftColor: palette.green,
  },
  // the trip under way: the whole card is tinted and outlined in the passenger's green, its Open button filled
  runningCard: {
    backgroundColor: palette.greenSoft,
    borderWidth: 2,
    borderColor: palette.green,
    borderLeftWidth: 6,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
