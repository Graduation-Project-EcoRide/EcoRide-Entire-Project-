import { useState } from "react";
import { Linking, Share, StyleSheet, View } from "react-native";
import type { Booking } from "../api/bookings";
import { errorMessage } from "../api/errors";
import { formatTime } from "../api/format";
import { Button, Card, Notice, Txt } from "../components/primitives";
import { useLocale } from "../i18n/LocaleContext";
import { palette } from "../theme";
import { raiseSos } from "./sos";

/**
 * SOS (UC-25, FR26): a red button; after a confirmation it opens the phone's dialler with 911 and sends the emergency to EcoRide
 * Support with the last known position. `bookingId` for a passenger, `rideId` for the driver of a ride in progress.
 */
export function SosButton({ bookingId, rideId, position }: { bookingId?: number; rideId?: number; position?: { lng: number; lat: number } | null }) {
  const { tr } = useLocale();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");

  const confirm = async () => {
    setAsking(false);
    void Linking.openURL("tel:911").catch(() => undefined);
    try {
      const result = await raiseSos({
        ...(bookingId !== undefined ? { bookingId } : {}),
        ...(rideId !== undefined ? { rideId } : {}),
        ...(position ? { lng: position.lng, lat: position.lat } : {}),
        occurredAt: new Date().toISOString(),
      });
      setMessage(
        result === "sent"
          ? tr("EcoRide Support was alerted.", "تم تنبيه دعم EcoRide.")
          : tr("No connection: the alert will be sent to EcoRide Support as soon as there is one.", "لا يوجد اتصال: سيُرسل التنبيه إلى دعم EcoRide فور توفر الاتصال."),
      );
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
  };

  return (
    <View style={{ gap: 8 }}>
      {asking ? (
        <Card style={styles.confirm}>
          <Txt size={16} weight="800" color={palette.danger}>{tr("Call 911 and alert EcoRide?", "الاتصال بالرقم 911 وتنبيه EcoRide؟")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("The phone opens the dialler with 911, and EcoRide Support gets your trip and position.", "يفتح الهاتف الاتصال بالرقم 911، ويتلقى دعم EcoRide رحلتك وموقعك.")}</Txt>
          <Button danger title={tr("Call 911 now", "اتصل بـ911 الآن")} onPress={() => void confirm()} />
          <Button title={tr("Cancel", "إلغاء")} secondary onPress={() => setAsking(false)} />
        </Card>
      ) : (
        <Button danger title={tr("SOS", "طوارئ SOS")} onPress={() => setAsking(true)} />
      )}
      {message ? <Notice>{message}</Notice> : null}
    </View>
  );
}

/** Share the trip (FR26): the driver, the vehicle and its plate, the route and the expected arrival, through the phone's share sheet. */
export function ShareTrip({ booking }: { booking: Booking }) {
  const { tr, rtl } = useLocale();
  const share = () => {
    const vehicle = booking.ride.vehicle;
    const lines = [
      tr("My EcoRide trip", "رحلتي على EcoRide"),
      `${tr("Driver", "السائق")}: ${booking.ride.driver?.fullName ?? "—"}`,
      `${tr("Vehicle", "المركبة")}: ${[vehicle?.model, vehicle?.color, vehicle?.plateNumber].filter(Boolean).join(" · ")}`,
      `${booking.pickup.address} → ${booking.dropoff.address}`,
      ...(booking.ride.estArrivalAt ? [`${tr("Expected arrival", "الوصول المتوقع")}: ${formatTime(booking.ride.estArrivalAt, rtl)}`] : []),
    ];
    void Share.share({ message: lines.join("\n") }).catch(() => undefined);
  };
  return <Button title={tr("Share trip", "مشاركة الرحلة")} secondary onPress={share} />;
}

const styles = StyleSheet.create({
  confirm: { borderColor: palette.danger, borderWidth: 1 },
});
