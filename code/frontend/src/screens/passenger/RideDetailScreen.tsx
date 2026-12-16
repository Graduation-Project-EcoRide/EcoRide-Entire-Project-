import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney } from "../../api/format";
import { getPublicProfile, getPublicRide, requestBooking } from "../../api/bookings";
import { fareRangeText, Line, PersonLine } from "../../bookings";
import { Button, Card, Chip, Notice, PageScroll, RouteLine, SectionTitle, Txt } from "../../components/primitives";
import { RideMap } from "../../components/RideMap";
import { ChoiceChips } from "../../components/shared";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { usePublicSettings } from "../../settings/SettingsContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";

/**
 * A ride found by the search (UC-03): the driver's public profile (photo, rating, reviews, vehicle), the route on the map, the
 * fare for the passenger's own part, the way to pay and the deposit. "Request to join" sends the request; each refusal has a text.
 */
export function RideDetailScreen() {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { selectedRide, searchResult, paymentMethod, setPaymentMethod, setSelectedBookingId } = useAppState();
  const settings = usePublicSettings();
  const rideId = selectedRide?.rideId ?? null;
  const driverId = selectedRide?.driver.id ?? null;
  const ride = useServerData(() => getPublicRide(rideId ?? 0), { events: ["ride:updated"] });
  const profile = useServerData(() => (driverId === null ? Promise.resolve(null) : getPublicProfile(driverId)));
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<ApiError | null>(null);

  if (!selectedRide || !searchResult) return <PageScroll><Txt size={14} color={palette.muted}>{tr("Choose a ride first.", "اختر رحلة أولاً.")}</Txt></PageScroll>;

  const send = async () => {
    setSending(true);
    setRefusal(null);
    try {
      const booking = await requestBooking({ rideId: selectedRide.rideId, pickup: searchResult.pickup, dropoff: searchResult.dropoff, paymentMethod });
      setSelectedBookingId(booking.id);
      go("booking");
    } catch (error) {
      setRefusal(error instanceof ApiError ? error : new ApiError(0, "NETWORK_ERROR", null));
    }
    setSending(false);
  };

  const reviews = profile.data?.reviews.slice(0, 3) ?? [];
  const vehicle = profile.data?.vehicle ?? selectedRide.vehicle;
  const lowBalance = refusal?.code === "INSUFFICIENT_BALANCE" || refusal?.code === "NEGATIVE_BALANCE";

  return (
    <PageScroll>
      <Card>
        <View style={[styles.top, rtl && { flexDirection: "row-reverse" }]}>
          <PersonLine person={selectedRide.driver} size={54} />
        </View>
        <Chip label={vehicle?.type === "hybrid" ? tr("Hybrid", "هجينة") : tr("Electric", "كهربائية")} />
        {vehicle?.model ? <Txt size={13} color={palette.muted}>{vehicle.model} · {vehicle.color}</Txt> : null}
        <View style={styles.divider} />
        <Txt size={13} weight="700" color={palette.muted}>{formatDateTime(selectedRide.departureAt, rtl)}</Txt>
        <RouteLine from={searchResult.pickup.address} to={searchResult.dropoff.address} />
        <Line label={tr("The ride", "الرحلة")} value={`${selectedRide.startAddress} → ${selectedRide.endAddress}`} />
        <Line label={tr("Available seats", "المقاعد المتاحة")} value={String(ride.data?.seatsAvailable ?? selectedRide.seatsAvailable)} />
        <Line label={tr("Your part of the route", "جزؤك من المسار")} value={`${selectedRide.segmentKm.toFixed(1)} km`} />
        <Line label={tr("Estimated fare", "الأجرة التقديرية")} value={fareRangeText(selectedRide.fareRange, tr)} />
      </Card>
      {ride.data ? <RideMap start={ride.data.start} end={ride.data.end} stops={ride.data.stops} route={ride.data.route} /> : null}
      {ride.error && !ride.data ? <Notice>{errorMessage(ride.error, tr)}</Notice> : null}
      {reviews.length > 0 ? (
        <Card>
          <SectionTitle title={tr("What riders say", "ماذا يقول الركاب")} />
          {reviews.map((review, index) => (
            <Txt key={index} size={13} color={palette.muted}>{`${"★".repeat(review.rating ?? 0)} ${review.review ?? ""}`.trim()}</Txt>
          ))}
        </Card>
      ) : null}
      <Card>
        <Txt size={14} weight="700" color="accent">{tr("Payment preference", "طريقة الدفع")}</Txt>
        <ChoiceChips
          options={(["wallet", "cash"] as const).map((method) => ({ value: method, label: method === "wallet" ? tr("Wallet", "المحفظة") : tr("Cash", "نقداً") }))}
          value={paymentMethod}
          onSelect={setPaymentMethod}
        />
        <Txt size={13} color={palette.muted}>
          {tr(
            `The request starts as Pending and holds a ${settings ? formatMoney(settings.depositJod, tr) : "1.00 JOD"} deposit from your wallet. The seat is yours only after the driver accepts.`,
            `يبدأ الطلب بحالة قيد الانتظار ويحجز عربوناً بقيمة ${settings ? formatMoney(settings.depositJod, tr) : "1.00 دينار"} من محفظتك. لا يكون المقعد لك إلا بعد قبول السائق.`,
          )}
        </Txt>
      </Card>
      {refusal ? <Notice>{errorMessage(refusal, tr)}</Notice> : null}
      {lowBalance ? <Button title={tr("Open wallet", "فتح المحفظة")} secondary onPress={() => go("wallet")} /> : null}
      <Button title={sending ? tr("Sending…", "جارٍ الإرسال…") : tr("Request to join", "طلب الانضمام")} onPress={() => void send()} disabled={sending} />
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  divider: { height: 1, backgroundColor: palette.line },
});
