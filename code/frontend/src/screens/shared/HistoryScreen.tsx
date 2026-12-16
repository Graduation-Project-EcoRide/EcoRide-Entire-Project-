import { useState } from "react";
import { View } from "react-native";
import { bookingHistory, type Booking } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney } from "../../api/format";
import { reasonText } from "../../api/reasons";
import { rideHistory, type RideSummary } from "../../api/rides";
import { BookingChip, Line, PersonLine } from "../../bookings";
import { Button, Card, Chip, Notice, PageScroll, RouteLine, Txt } from "../../components/primitives";
import { shared } from "../../components/sharedStyles";
import { rideStatusLabel } from "../../driver/rides";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import { palette } from "../../theme";

type Tr = (en: string, ar: string) => string;

const paymentText = (status: Booking["paymentStatus"], tr: Tr) =>
  status === "paid" ? tr("Paid", "مدفوعة") : status === "disputed" ? tr("Disputed", "متنازع عليها") : status === "defaulted" ? tr("Not paid in time", "لم تُدفع في الوقت") : tr("Not paid", "غير مدفوعة");

/** Pages of a history: the first when the screen opens (and after a money or ride event), more on "Show more". */
function usePaged<T>(load: (page: number) => Promise<{ items: T[]; hasMore: boolean }>, events: readonly string[]) {
  const first = useServerData(() => load(1), { events, notifications: /^(FARE_|BOOKING_|RIDE_|RATE_TRIP|PAYMENT_DISPUTED)/ });
  const [more, setMore] = useState<{ base: unknown; items: T[]; page: number; hasMore: boolean } | null>(null);
  const extra = more && more.base === first.data ? more : null;
  const items = [...(first.data?.items ?? []), ...(extra?.items ?? [])];
  const hasMore = extra ? extra.hasMore : (first.data?.hasMore ?? false);
  const loadMore = async () => {
    const page = (extra?.page ?? 1) + 1;
    const next = await load(page);
    setMore({ base: first.data, items: [...(extra?.items ?? []), ...next.items], page, hasMore: next.hasMore });
  };
  return { items, hasMore, loaded: first.data !== null, error: first.error, loadMore };
}

function PassengerHistory() {
  const { tr, rtl } = useLocale();
  const history = usePaged<Booking>(bookingHistory, ["booking:updated"]);
  return (
    <>
      {history.error && !history.loaded ? <Notice>{errorMessage(history.error, tr)}</Notice> : null}
      {history.loaded && history.items.length === 0 ? <Txt size={14} color={palette.muted}>{tr("No ride history available", "لا يوجد سجل رحلات")}</Txt> : null}
      {history.items.map((booking) => (
        <Card key={booking.id}>
          <PersonLine person={booking.ride.driver} trailing={<BookingChip booking={booking} />} />
          {booking.ride.departureAt ? <Txt size={12} color={palette.muted}>{formatDateTime(booking.ride.departureAt, rtl)}</Txt> : null}
          <RouteLine from={booking.pickup.address} to={booking.dropoff.address} />
          {booking.reasonCode ? <Txt size={12} color={palette.muted}>{reasonText(booking.reasonCode, tr)}</Txt> : null}
          {booking.fare ? <Line label={tr("Fare", "الأجرة")} value={`${formatMoney(booking.fare, tr)} · ${paymentText(booking.paymentStatus, tr)}`} /> : null}
          {booking.rating.given != null || booking.rating.received != null ? (
            <Line label={tr("Ratings (given · received)", "التقييمات (المُعطى · المُستلم)")} value={`${booking.rating.given ?? "—"}★ · ${booking.rating.received ?? "—"}★`} />
          ) : null}
        </Card>
      ))}
      {history.hasMore ? <Button title={tr("Show more", "عرض المزيد")} secondary onPress={() => void history.loadMore()} /> : null}
    </>
  );
}

/** The driver's ended rides (the Activity tab); a ride opens My ride, with each passenger's fare and rating. */
export function DriverHistory() {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { setDriverRideId } = useAppState();
  const history = usePaged<RideSummary>(rideHistory, ["ride:updated"]);
  return (
    <>
      {history.error && !history.loaded ? <Notice>{errorMessage(history.error, tr)}</Notice> : null}
      {history.loaded && history.items.length === 0 ? <Txt size={14} color={palette.muted}>{tr("No ride history available", "لا يوجد سجل رحلات")}</Txt> : null}
      {history.items.map((ride) => (
        <Card key={ride.id} onPress={() => { setDriverRideId(ride.id ?? null); go("driverRide"); }}>
          <View style={[shared.rideTop, rtl && { flexDirection: "row-reverse" }]}>
            <Txt size={13} weight="700" color="accent">{ride.departureAt ? formatDateTime(ride.departureAt, rtl) : ""}</Txt>
            {ride.status ? <Chip label={rideStatusLabel(ride.status, tr)} tone={ride.status === "completed" ? "teal" : "gray"} /> : null}
          </View>
          <RouteLine from={ride.startAddress ?? ""} to={ride.endAddress ?? ""} />
          {ride.cancelReason ? <Txt size={12} color={palette.muted}>{reasonText(ride.cancelReason, tr)}</Txt> : null}
          {ride.status === "completed" ? (
            <Line label={tr("Trips · fares", "الرحلات · الأجور")} value={`${ride.completedBookings ?? 0} · ${formatMoney(ride.fareTotal ?? "0.00", tr)}`} />
          ) : null}
          {ride.actualKm != null ? <Line label={tr("Distance driven", "المسافة المقطوعة")} value={`${ride.actualKm.toFixed(1)} km`} /> : null}
        </Card>
      ))}
      {history.hasMore ? <Button title={tr("Show more", "عرض المزيد")} secondary onPress={() => void history.loadMore()} /> : null}
    </>
  );
}

/** Ride history (UC-10, F48): the passenger's ended bookings or the driver's ended rides, with the outcome, the fare, the payment and the ratings. */
export function HistoryScreen() {
  const { tr } = useLocale();
  const { isDriver } = useSession();
  return (
    <PageScroll>
      <Txt size={19} weight="700">{isDriver ? tr("Rides you drove", "الرحلات التي قدتها") : tr("Recent rides", "الرحلات الأخيرة")}</Txt>
      {isDriver ? <DriverHistory /> : <PassengerHistory />}
    </PageScroll>
  );
}
