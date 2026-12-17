import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { bookingCancellationPreview, cancelBooking, changePaymentMethod, getBooking, type PaymentMethod } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney } from "../../api/format";
import { reasonText } from "../../api/reasons";
import { PassengerPayment, RateTrip } from "../../payments";
import type { SupportCategory } from "../../api/support";
import { ShareTrip } from "../../safety/SafetyBar";
import { BookingChip, fareRangeText, Line, PersonLine, useTimeLeft } from "../../bookings";
import { Button, Card, Notice, PageScroll, RouteLine, Txt } from "../../components/primitives";
import { AppIcon, ChoiceChips } from "../../components/shared";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";

type Cancelling = { cancellable: boolean; free: boolean; rule: string | null; depositAtRisk: string };

/**
 * One booking of the passenger (UC-03, UC-04, FR08-FR10). It follows the server: pending with the time left, accepted with the
 * plate and the chat, then the end states with their reason. Wallet or cash can change until the fare is paid. Cancelling shows
 * its cost first (free, or the deposit goes to the driver), then asks to confirm.
 */
export function BookingScreen() {
  const { tr, rtl } = useLocale();
  const { go, tabTo, showNotice } = useNavigation();
  const { selectedBookingId, setChatBookingId, setSupportCategory, setSupportBookingId, setSupportRideId } = useAppState();
  // a support request about this booking (FR22: a no-show is disputed within 48 hours; the server checks the window)
  const help = (category: SupportCategory) => {
    setSupportCategory(category);
    setSupportBookingId(bookingId);
    setSupportRideId(null);
    go("support");
  };
  const bookingId = selectedBookingId ?? 0;
  const { data: booking, error, reload, setData } = useServerData(() => getBooking(bookingId), {
    events: ["booking:updated"],
    notifications: /^(BOOKING_|RIDE_|PASSENGER_REMOVED|FARE_|DROPPED_OFF|MARKED_)/,
  });
  const left = useTimeLeft(booking?.status === "pending" ? booking.expiresAt : null);
  const [cancelling, setCancelling] = useState<Cancelling | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (!booking) {
    return (
      <PageScroll>
        {error ? (
          <>
            <Notice>{errorMessage(error, tr)}</Notice>
            <Button title={tr("Try again", "حاول مجدداً")} secondary onPress={() => void reload()} />
          </>
        ) : (
          <Txt size={14} color={palette.muted}>{tr("Loading…", "جارٍ التحميل…")}</Txt>
        )}
      </PageScroll>
    );
  }

  const live = booking.status === "pending" || booking.status === "accepted";
  const payable = booking.paymentStatus !== "paid" && booking.paymentStatus !== "defaulted" && booking.status !== "rejected" && booking.status !== "expired" && booking.status !== "cancelled" && booking.status !== "no_show";
  const ended = booking.status === "rejected" || booking.status === "expired" || booking.status === "cancelled";
  const vehicle = booking.ride.vehicle;

  const choose = async (method: PaymentMethod) => {
    if (method === booking.paymentMethod) return;
    setBusy(true);
    setMessage("");
    try {
      setData(await changePaymentMethod(booking.id, method));
    } catch (failure) {
      setMessage(errorMessage(failure, tr));
    }
    setBusy(false);
  };

  const askCancel = async () => {
    setBusy(true);
    setMessage("");
    try {
      setCancelling(await bookingCancellationPreview(booking.id));
    } catch (failure) {
      setMessage(errorMessage(failure, tr));
    }
    setBusy(false);
  };

  const confirmCancel = async () => {
    setBusy(true);
    try {
      await cancelBooking(booking.id);
      setCancelling(null);
      await reload();
      showNotice(tr("The booking was cancelled.", "تم إلغاء الحجز."));
    } catch (failure) {
      setMessage(errorMessage(failure, tr));
    }
    setBusy(false);
  };

  return (
    <PageScroll>
      <Card>
        <View style={[styles.status, rtl && { flexDirection: "row-reverse" }]}>
          <View style={styles.statusIcon}><AppIcon name={ended ? "close-circle-outline" : booking.status === "pending" ? "time-outline" : "checkmark-circle-outline"} color={ended ? palette.muted : booking.status === "pending" ? palette.warning : "accent"} size={25} /></View>
          <View style={{ flex: 1, gap: 4 }}>
            <BookingChip booking={booking} />
            <Txt size={13} color={palette.muted}>
              {booking.status === "pending"
                ? left
                  ? tr(`Waiting for the driver. Time left: ${left}.`, `بانتظار السائق. الوقت المتبقي: ${left}.`)
                  : tr("Waiting for the driver.", "بانتظار السائق.")
                : booking.status === "accepted"
                  ? tr("The driver accepted. Your seat is booked.", "قبل السائق طلبك. تم حجز مقعدك.")
                  : booking.status === "on_board"
                    ? tr("You are on board.", "أنت على متن الرحلة.")
                    : booking.status === "completed"
                      ? tr("The trip is complete.", "اكتملت الرحلة.")
                      : ended
                        ? booking.reasonCode
                          ? reasonText(booking.reasonCode, tr)
                          : booking.status === "expired"
                            ? tr("Nobody answered in time.", "لم يرد أحد في الوقت المناسب.")
                            : tr("This booking is over.", "انتهى هذا الحجز.")
                        : tr("This booking is over.", "انتهى هذا الحجز.")}
            </Txt>
          </View>
        </View>
        <RouteLine from={booking.pickup.address} to={booking.dropoff.address} />
        {booking.ride.departureAt ? <Line label={tr("Departure", "المغادرة")} value={formatDateTime(booking.ride.departureAt, rtl)} /> : null}
      </Card>
      <Card>
        <PersonLine person={booking.ride.driver} />
        {vehicle?.model ? <Line label={tr("Vehicle", "المركبة")} value={`${vehicle.model} · ${vehicle.color ?? ""}`} /> : null}
        {vehicle?.plateNumber ? <Line label={tr("Plate number", "رقم اللوحة")} value={vehicle.plateNumber} /> : null}
        <Line label={booking.fare ? tr("Fare", "الأجرة") : tr("Estimated fare", "الأجرة التقديرية")} value={booking.fare ? formatMoney(booking.fare, tr) : fareRangeText(booking.fareRange, tr)} />
        {payable ? (
          <>
            <Txt size={13} weight="700" color="accent">{tr("Payment preference", "طريقة الدفع")}</Txt>
            <ChoiceChips
              options={(["wallet", "cash"] as const).map((method) => ({ value: method, label: method === "wallet" ? tr("Wallet", "المحفظة") : tr("Cash", "نقداً") }))}
              value={booking.paymentMethod}
              onSelect={(method) => void choose(method)}
            />
          </>
        ) : (
          <Line label={tr("Payment", "الدفع")} value={booking.paymentMethod === "wallet" ? tr("Wallet", "المحفظة") : tr("Cash", "نقداً")} />
        )}
      </Card>
      {message ? <Notice>{message}</Notice> : null}
      <PassengerPayment booking={booking} onChanged={() => void reload()} />
      {booking.paymentStatus === "paid" && booking.rating.given == null ? (
        <Card>
          <RateTrip bookingId={booking.id} name={booking.ride.driver?.fullName ?? "—"} onRated={() => void reload()} />
        </Card>
      ) : null}
      {booking.rating.given != null ? <Txt size={13} color={palette.muted}>{tr(`You rated this trip ${booking.rating.given}★.`, `قيّمت هذه الرحلة ${booking.rating.given}★.`)}</Txt> : null}
      {cancelling ? (
        <Card>
          <Txt size={16} weight="800" color="accent">{tr("Cancel this booking?", "إلغاء هذا الحجز؟")}</Txt>
          {cancelling.free ? (
            <Txt size={13} color={palette.muted}>{tr("It is free. Your deposit goes back to your wallet.", "الإلغاء مجاني. يعود عربونك إلى محفظتك.")}</Txt>
          ) : (
            <Notice>{tr(`It is late, so the ${formatMoney(cancelling.depositAtRisk, tr)} deposit goes to the driver.`, `الإلغاء متأخر، لذلك يذهب عربون ${formatMoney(cancelling.depositAtRisk, tr)} إلى السائق.`)}</Notice>
          )}
          <Button title={busy ? tr("Cancelling…", "جارٍ الإلغاء…") : tr("Cancel the booking", "إلغاء الحجز")} onPress={() => void confirmCancel()} disabled={busy} />
          <Button title={tr("Keep the booking", "الإبقاء على الحجز")} secondary onPress={() => setCancelling(null)} disabled={busy} />
        </Card>
      ) : null}
      {booking.chatOpen ? <Button title={tr("Message driver", "مراسلة السائق")} onPress={() => { setChatBookingId(booking.id); go("conversation"); }} icon={<AppIcon name="chatbubble-outline" color={palette.white} size={17} />} /> : null}
      {booking.status === "accepted" || booking.status === "on_board" ? (
        <>
          <Button title={tr("Open the trip map", "فتح خريطة الرحلة")} secondary onPress={() => go("map")} icon={<AppIcon name="map-outline" color="accent" size={17} />} />
          <ShareTrip booking={booking} />
        </>
      ) : null}
      {booking.status === "no_show" ? (
        <Button title={tr("Dispute the no-show", "الاعتراض على عدم الحضور")} secondary onPress={() => help("no_show_dispute")} />
      ) : null}
      {live && !cancelling ? <Button title={tr("Cancel booking", "إلغاء الحجز")} secondary onPress={() => void askCancel()} disabled={busy} /> : null}
      <Button title={tr("Get help with this booking", "طلب المساعدة بخصوص هذا الحجز")} secondary onPress={() => help(booking.paymentMethod === "cash" && booking.paymentStatus === "disputed" ? "cash_dispute" : "ride_dispute")} />
      <Button title={tr("Open wallet", "فتح المحفظة")} secondary onPress={() => go("wallet")} />
      <Button title={tr("Back to Home", "العودة إلى الرئيسية")} onPress={() => tabTo("home")} />
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: palette.surfaceSoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
