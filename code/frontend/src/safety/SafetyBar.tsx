import { Share } from "react-native";
import type { Booking } from "../api/bookings";
import { formatTime } from "../api/format";
import { Button } from "../components/primitives";
import { useLocale } from "../i18n/LocaleContext";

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
