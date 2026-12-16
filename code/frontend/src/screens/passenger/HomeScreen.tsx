import { StyleSheet, View } from "react-native";
import {
  Button,
  Card,
  Notice,
  PageScroll,
  RouteLine,
  SectionTitle,
  Txt,
} from "../../components/primitives";
import {
  AppIcon,
  useGreeting,
  InfoRow,
  WalletCard,
} from "../../components/shared";
import { shared } from "../../components/sharedStyles";
import { listMyBookings } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { BookingChip, PersonLine } from "../../bookings";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { useSession } from "../../state/SessionContext";
import { useNavigation } from "../../state/NavigationContext";
import { formatDateTime, formatMoney } from "../../api/format";
import { useWallet } from "../../wallet/useWallet";
import { MaintenanceBanner } from "../../notifications/MaintenanceBanner";
import { PendingRatings } from "../../payments";

export function HomeScreen() {
  const { rtl, tr } = useLocale();
  const { go, tabTo } = useNavigation();
  const { setSelectedBookingId, setChatBookingId } = useAppState();
  const { userName } = useSession();
  const greeting = useGreeting();
  const { wallet } = useWallet();
  const bookings = useServerData(() => listMyBookings("active"), { events: ["booking:updated"], notifications: /^(BOOKING_|RIDE_|PASSENGER_REMOVED|FARE_|DROPPED_OFF)/ });
  const openBooking = (id: number) => {
    setSelectedBookingId(id);
    go("booking");
  };
  const openChat = (id: number) => {
    setChatBookingId(id);
    go("conversation");
  };
  return (
    <PageScroll>
      <View style={[shared.greetingRow, rtl && { flexDirection: "row-reverse" }]}>
        <View style={{ flex: 1 }}>
          <Txt size={13} color={palette.muted}>
            {greeting}
          </Txt>
          <Txt size={23} weight="800" color="accent">
            {userName.split(" ")[0]}
          </Txt>
        </View>
      </View>
      <MaintenanceBanner />
      <PendingRatings />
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
      <SectionTitle
        title={tr("Booked rides", "الرحلات المحجوزة")}
        action={tr("View all", "عرض الكل")}
        onAction={() => go("history")}
      />
      {bookings.error && bookings.data === null ? <Notice>{errorMessage(bookings.error, tr)}</Notice> : null}
      {bookings.data?.length === 0 ? <Txt size={13} color={palette.muted}>{tr("You have no active bookings. Find a ride below.", "ليس لديك حجوزات نشطة. ابحث عن رحلة أدناه.")}</Txt> : null}
      {(bookings.data ?? []).map((booking) => (
        <Card key={booking.id}>
          <View style={[shared.rideTop, rtl && { flexDirection: "row-reverse" }]}>
            <PersonLine person={booking.ride.driver} trailing={<BookingChip booking={booking} />} />
          </View>
          <RouteLine from={`${booking.ride.departureAt ? formatDateTime(booking.ride.departureAt, rtl) : ""} · ${booking.pickup.address}`} to={booking.dropoff.address} />
          <View style={[shared.buttonRow, rtl && { flexDirection: "row-reverse" }]}>
            <Button
              title={booking.chatOpen ? tr("Message driver", "مراسلة السائق") : tr("Chat after acceptance", "المراسلة بعد القبول")}
              compact
              secondary
              disabled={!booking.chatOpen}
              onPress={() => openChat(booking.id)}
              icon={<AppIcon name="chatbubble-outline" color="accent" size={16} />}
            />
            <Button title={tr("Open", "فتح")} compact secondary onPress={() => openBooking(booking.id)} />
          </View>
        </Card>
      ))}
      <Button
        title={tr("Find a ride", "ابحث عن رحلة")}
        onPress={() => tabTo("rides")}
        icon={<AppIcon name="search-outline" color={palette.white} size={18} />}
      />
      <Button
        title={tr("View ride history", "عرض سجل الرحلات")}
        secondary
        onPress={() => go("history")}
      />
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
});
