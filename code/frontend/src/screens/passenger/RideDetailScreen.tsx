import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatDistance, formatMoney } from "../../api/format";
import { addressAt, type Place } from "../../api/geo";
import { getPublicProfile, getPublicRide, requestBooking, type SearchItem } from "../../api/bookings";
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
 * A ride of the wider search (F55) does not pass near both of the passenger's points: it is requested at the points of its route nearest
 * to them (`meetPickup`, `meetDropoff`), named here with the address lookup, and the screen says how far the passenger walks to each.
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
  const meeting = useMeetingPlaces(selectedRide && selectedRide.matchType !== "exact" ? selectedRide : null);

  if (!selectedRide || !searchResult) return <PageScroll><Txt size={14} color={palette.muted}>{tr("Choose a ride first.", "اختر رحلة أولاً.")}</Txt></PageScroll>;

  // an exact match is requested at the passenger's own points; a nearby one at the meeting points, once they have a name
  const exact = selectedRide.matchType === "exact";
  const places = exact ? { pickup: searchResult.pickup, dropoff: searchResult.dropoff } : meeting;

  const send = async () => {
    if (!places) return;
    setSending(true);
    setRefusal(null);
    try {
      const booking = await requestBooking({ rideId: selectedRide.rideId, pickup: places.pickup, dropoff: places.dropoff, paymentMethod });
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
        <RouteLine from={places?.pickup.address ?? "…"} to={places?.dropoff.address ?? "…"} />
        <Line label={tr("The ride", "الرحلة")} value={`${selectedRide.startAddress} → ${selectedRide.endAddress}`} />
        <Line label={tr("Available seats", "المقاعد المتاحة")} value={String(ride.data?.seatsAvailable ?? selectedRide.seatsAvailable)} />
        <Line label={tr("Your part of the route", "جزؤك من المسار")} value={`${selectedRide.segmentKm.toFixed(1)} km`} />
        <Line label={tr("Estimated fare", "الأجرة التقديرية")} value={fareRangeText(selectedRide.fareRange, tr)} />
      </Card>
      {exact ? null : (
        <Card style={styles.meet}>
          <Txt size={14} weight="700" color={palette.warning}>{tr("This ride does not pass right by you", "هذه الرحلة لا تمر بجانبك تماماً")}</Txt>
          <Line label={tr("You board at", "تركب من")} value={`${meeting?.pickup.address ?? "…"} · ${tr(`${formatDistance(selectedRide.pickupDistanceM, tr)} from your pick-up`, `${formatDistance(selectedRide.pickupDistanceM, tr)} من نقطة انطلاقك`)}`} />
          <Line label={tr("You get off at", "تنزل في")} value={`${meeting?.dropoff.address ?? "…"} · ${tr(`${formatDistance(selectedRide.dropoffDistanceM, tr)} from your drop-off`, `${formatDistance(selectedRide.dropoffDistanceM, tr)} من وجهتك`)}`} />
          <Txt size={12} color={palette.muted}>{tr("The request is sent with these two points of the ride's route.", "يُرسل الطلب بهاتين النقطتين من مسار الرحلة.")}</Txt>
        </Card>
      )}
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
      <Button title={sending ? tr("Sending…", "جارٍ الإرسال…") : tr("Request to join", "طلب الانضمام")} onPress={() => void send()} disabled={sending || !places} />
    </PageScroll>
  );
}

/** The names of a nearby ride's meeting points (F55), from the address lookup; a point without a name is still a point of the route. */
function useMeetingPlaces(item: SearchItem | null): { pickup: Place; dropoff: Place } | null {
  const { tr, rtl } = useLocale();
  const [named, setNamed] = useState<{ rideId: number; pickup: Place; dropoff: Place } | null>(null);
  const rideId = item?.rideId ?? null;
  useEffect(() => {
    if (!item) return;
    let active = true;
    const name = (point: { lng: number; lat: number }) => addressAt(point, rtl ? "ar" : "en").catch(() => tr("A point on the ride's route", "نقطة على مسار الرحلة"));
    void Promise.all([name(item.meetPickup), name(item.meetDropoff)]).then(([pickup, dropoff]) => {
      if (active) setNamed({ rideId: item.rideId, pickup: { address: pickup, ...item.meetPickup }, dropoff: { address: dropoff, ...item.meetDropoff } });
    });
    return () => {
      active = false;
    };
    // once per ride and language: `item` is the same search result while the screen is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideId, rtl]);
  return named && named.rideId === rideId ? { pickup: named.pickup, dropoff: named.dropoff } : null;
}

const styles = StyleSheet.create({
  meet: { borderWidth: 1, borderColor: palette.warning, backgroundColor: palette.warningSoft },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  divider: { height: 1, backgroundColor: palette.line },
});
