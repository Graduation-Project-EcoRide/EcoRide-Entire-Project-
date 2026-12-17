import { useEffect, useState } from "react";
import { View } from "react-native";
import { getPublicRide, listMyBookings, type Booking } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { formatDateTime, formatMoney } from "../../api/format";
import { lastLocation } from "../../api/trips";
import { BookingChip, PersonLine } from "../../bookings";
import { Card, PageScroll, RouteLine, Txt } from "../../components/primitives";
import { RideMap } from "../../components/RideMap";
import { useLocale } from "../../i18n/LocaleContext";
import { joinRide, leaveRide } from "../../realtime/socket";
import { useServerData, useSocketEvent } from "../../realtime/useSocket";
import { ShareTrip } from "../../safety/SafetyBar";
import { useAppState } from "../../state/AppStateContext";
import { palette } from "../../theme";

const STALE_MS = 15_000;

/**
 * The booking to show on the map: the one opened from Home or Booking when it is still active, else on board first, then an
 * accepted one whose ride is under way, then the next accepted one (a notification opens the map without a booking).
 */
const current = (bookings: Booking[], chosen: number | null) =>
  bookings.find((b) => b.id === chosen && (b.status === "accepted" || b.status === "on_board")) ??
  bookings.find((b) => b.status === "on_board") ??
  bookings.find((b) => b.status === "accepted" && b.ride.status === "in_progress") ??
  bookings.find((b) => b.status === "accepted") ??
  null;

type Position = { lng: number; lat: number; at: string };

/** The driver's live position for a ride in progress: the last known one when the screen opens, then each `ride:location`. */
function useDriverPosition(rideId: number | null, live: boolean) {
  const [position, setPosition] = useState<{ rideId: number; value: Position } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (rideId === null || !live) return;
    let active = true;
    void joinRide(rideId);
    lastLocation(rideId).then(
      (last) => {
        if (active) setPosition({ rideId, value: { lng: last.lng, lat: last.lat, at: last.updatedAt } });
      },
      // NO_LOCATION_YET: the driver has not sent a fix yet ("Waiting for the driver")
      (error: unknown) => {
        if (!(error instanceof ApiError)) return;
      },
    );
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      active = false;
      clearInterval(timer);
      leaveRide(rideId);
    };
  }, [rideId, live]);

  useSocketEvent<{ rideId: number; lng: number; lat: number; at: string }>("ride:location", (event) => {
    if (event.rideId === rideId) setPosition({ rideId, value: { lng: event.lng, lat: event.lat, at: event.at } });
  });

  const value = position && position.rideId === rideId ? position.value : null;
  return value ? { ...value, stale: now - new Date(value.at).getTime() > STALE_MS } : null;
}

/**
 * The passenger's trip map (FR11, UC-26), a screen of its own opened from Home, Booking and the trip notifications (it was the
 * Map tab): the ride's route, and while it is in progress the driver's live position ("Waiting for the driver" before the
 * first fix; after 15 seconds without one, the last position with the time it was updated). The state follows the
 * booking (`booking:updated`): on the way, arrived, on board, dropped off.
 */
export function TripMap() {
  const { tr, rtl } = useLocale();
  const { selectedBookingId } = useAppState();
  const bookings = useServerData(() => listMyBookings("active"), { events: ["booking:updated", "ride:updated"], notifications: /^(RIDE_|DRIVER_ARRIVED|DROPPED_OFF|BOOKING_)/ });
  const booking = bookings.data ? current(bookings.data, selectedBookingId) : null;
  const rideId = booking?.rideId ?? null;
  const inProgress = booking?.ride.status === "in_progress";
  const ride = useServerData(() => (rideId === null ? Promise.resolve(null) : getPublicRide(rideId)), { events: ["ride:updated"], key: rideId });
  const position = useDriverPosition(rideId, inProgress);

  if (!booking) {
    return (
      <PageScroll>
        <View>
          <Txt size={24} weight="800" color="accent">{tr("Trip map", "خريطة الرحلة")}</Txt>
          <Txt size={14} color={palette.muted}>{tr("Your trip on the map", "رحلتك على الخريطة")}</Txt>
        </View>
        <Card>
          <Txt size={14} weight="700">{tr("No trip in progress", "لا توجد رحلة جارية")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("When your driver starts the ride, its route and live position appear here.", "عندما يبدأ السائق الرحلة يظهر مسارها وموقعها المباشر هنا.")}</Txt>
        </Card>
      </PageScroll>
    );
  }

  const status = !inProgress
    ? booking.ride.departureAt
      ? tr(`The ride has not started. It leaves ${formatDateTime(booking.ride.departureAt, rtl)}.`, `لم تبدأ الرحلة بعد. تغادر ${formatDateTime(booking.ride.departureAt, rtl)}.`)
      : tr("The ride has not started.", "لم تبدأ الرحلة بعد.")
    : booking.status === "on_board"
      ? tr("You are on board.", "أنت على متن الرحلة.")
      : booking.arrivedAt
        ? tr("Your driver has arrived at the pick-up.", "وصل السائق إلى نقطة الانطلاق.")
        : position
          ? tr("Your driver is on the way.", "السائق في الطريق إليك.")
          : tr("Waiting for the driver", "بانتظار السائق");

  const data = ride.data;
  return (
    <PageScroll>
      <View>
        <Txt size={24} weight="800" color="accent">{tr("Trip map", "خريطة الرحلة")}</Txt>
        <Txt size={14} color={palette.muted}>{status}</Txt>
      </View>
      {data ? <RideMap start={booking.pickup} end={booking.dropoff} route={data.route} live={inProgress ? position : null} height={300} /> : null}
      <ShareTrip booking={booking} />
      <Card>
        <PersonLine person={booking.ride.driver} trailing={<BookingChip booking={booking} />} />
        <RouteLine from={booking.pickup.address} to={booking.dropoff.address} />
        {booking.ride.vehicle?.plateNumber ? <Txt size={13} color={palette.muted}>{booking.ride.vehicle.model} · {booking.ride.vehicle.plateNumber}</Txt> : null}
        {booking.fare ? <Txt size={13} weight="700">{tr("Fare", "الأجرة")}: {formatMoney(booking.fare, tr)}</Txt> : null}
      </Card>
    </PageScroll>
  );
}
