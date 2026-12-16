import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { errorMessage } from "../../api/errors";
import { formatDateTime, formatMoney } from "../../api/format";
import type { Booking } from "../../api/bookings";
import { listRideBookings, removePassenger, type RemoveReason } from "../../api/requests";
import { BookingChip, PersonLine } from "../../bookings";
import { DriverPayment, RateTrip } from "../../payments";
import { cancelRide, cancellationPreview, getDriverRide, type DriverCancelReason, type DriverRide } from "../../api/rides";
import { Button, Card, Chip, Notice, PageScroll, RouteLine, Txt } from "../../components/primitives";
import { RideMap } from "../../components/RideMap";
import { ChoiceChips, InfoRow } from "../../components/shared";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData, useSocketEvent } from "../../realtime/useSocket";
import { rideStatusLabel } from "../../driver/rides";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";
import type { RideDraft } from "../../types";
import { StartRide } from "./StartRide";

const FREE_REMOVAL_MS = 10 * 60 * 1000;

/**
 * The passengers of the ride: who is booked, and Remove for an accepted one while the ride has not started (UC-24, FR18).
 * The backend has no preview for a removal, so the cost shown first is worked out from the time of the acceptance: free within
 * 10 minutes, otherwise 1.00 JOD compensation. The answer of the server says what really happened.
 */
function Passengers({ ride }: { ride: DriverRide }) {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { setChatBookingId } = useAppState();
  const { data, reload } = useServerData(() => listRideBookings(ride.id), { events: ["booking:updated"], notifications: /^BOOKING_/ });
  const [removing, setRemoving] = useState<{ booking: Booking; free: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const people = (data ?? []).filter((booking) => ["accepted", "on_board", "completed"].includes(booking.status));

  const remove = async (reason: RemoveReason) => {
    if (!removing) return;
    setBusy(true);
    try {
      const done = await removePassenger(removing.booking.id, reason);
      setMessage(done.late ? tr("The passenger was removed. 1.00 JOD compensation was paid.", "تمت إزالة الراكب ودُفع تعويض 1.00 دينار.") : tr("The passenger was removed. No cost.", "تمت إزالة الراكب دون تكلفة."));
      setRemoving(null);
      await reload();
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  const reasons = ([
    ["VEHICLE_PROBLEM", "Vehicle problem", "مشكلة في المركبة"],
    ["EMERGENCY", "Emergency", "حالة طارئة"],
    ["SCHEDULE_CHANGE", "Schedule change", "تغيّر الجدول"],
    ["PASSENGER_UNREACHABLE", "Passenger unreachable", "تعذّر الوصول إلى الراكب"],
    ["OTHER", "Other", "سبب آخر"],
  ] as const).map(([value, en, ar]) => ({ value: value as RemoveReason | "", label: tr(en, ar) }));

  if (people.length === 0 && !message) return null;
  return (
    <Card>
      <Txt size={16} weight="800" color="accent">{tr("Passengers", "الركاب")}</Txt>
      {message ? <Notice>{message}</Notice> : null}
      {people.map((booking) => (
        <View key={booking.id} style={{ gap: 8 }}>
          <PersonLine person={booking.passenger} trailing={<BookingChip booking={booking} />} />
          <Txt size={12} color={palette.muted}>{booking.pickup.address} → {booking.dropoff.address}</Txt>
          {booking.status === "completed" && booking.fare ? <Txt size={13} weight="700">{tr("Fare", "الأجرة")}: {formatMoney(booking.fare, tr)}</Txt> : null}
          <DriverPayment booking={booking} onChanged={() => void reload()} />
          {booking.status === "completed" && booking.paymentStatus === "paid" && booking.rating.given == null ? (
            <RateTrip bookingId={booking.id} name={booking.passenger?.fullName ?? "—"} onRated={() => void reload()} />
          ) : null}
          {booking.chatOpen ? <View style={{ flexDirection: rtl ? "row-reverse" : "row" }}><Button title={tr("Message", "مراسلة")} compact secondary onPress={() => { setChatBookingId(booking.id); go("conversation"); }} /></View> : null}
          {booking.status === "accepted" && ride.status !== "in_progress" ? (
            removing?.booking.id === booking.id ? (
              <>
                <Notice>
                  {removing.free
                    ? tr("Free: it is within 10 minutes of the acceptance. The deposit goes back to the passenger.", "مجاني: ضمن 10 دقائق من القبول. يعود العربون إلى الراكب.")
                    : tr("Late: you pay the passenger 1.00 JOD compensation, and the deposit goes back to them.", "متأخر: تدفع للراكب تعويضاً بقيمة 1.00 دينار ويعود العربون إليه.")}
                </Notice>
                <Txt size={13} weight="700">{tr("Why are you removing the passenger?", "ما سبب إزالة الراكب؟")}</Txt>
                <ChoiceChips options={reasons} value="" onSelect={(reason) => reason && void remove(reason)} variant="chip" />
                <Button title={tr("Keep the passenger", "الإبقاء على الراكب")} compact secondary onPress={() => setRemoving(null)} disabled={busy} />
              </>
            ) : (
              <View style={{ flexDirection: rtl ? "row-reverse" : "row" }}>
                <Button
                  title={tr("Remove", "إزالة")}
                  compact
                  secondary
                  onPress={() => setRemoving({ booking, free: !booking.acceptedAt || Date.now() - new Date(booking.acceptedAt).getTime() <= FREE_REMOVAL_MS })}
                />
              </View>
            )
          ) : null}
        </View>
      ))}
    </Card>
  );
}

type Cancelling = { late: boolean; affectedPassengers: number; compensationPerPassenger: string; compensationTotal: string };

const draftOf = (ride: DriverRide): RideDraft => ({
  start: ride.start,
  end: ride.end,
  stops: ride.stops.map(({ address, lng, lat }) => ({ address, lng, lat })),
  departureAt: new Date(ride.departureAt),
  seats: String(ride.seatsTotal),
});

/**
 * One of the driver's rides (UC-22, UC-24, FR18, FR24): the route on the map, the times, the seats and the booking counts,
 * and the actions the ride allows. Edit: before any acceptance everything can change, through the map steps (start,
 * destination, route) and then the details; after it only the seats, upwards, so the map steps are skipped.
 * Cancel: the cost is shown first (free 12 hours or more before departure, otherwise 1.00 JOD to each accepted passenger),
 * then a reason is chosen. `ride:updated` reloads it.
 */
export function DriverRideScreen() {
  const { tr, rtl } = useLocale();
  const { driverRideId, setSupportCategory, setSupportBookingId, setSupportRideId, setRideEdit, setRidePlanFor } = useAppState();
  const { replaceWith, tabTo, go } = useNavigation();
  const [ride, setRide] = useState<DriverRide | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [mode, setMode] = useState<"view" | "cancel">("view");
  const [cancelling, setCancelling] = useState<Cancelling | null>(null);
  const [reason, setReason] = useState<DriverCancelReason | "">("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (driverRideId === null) return;
    try {
      setRide(await getDriverRide(driverRideId));
      setFailure(null);
    } catch (error) {
      setFailure(error);
    }
  }, [driverRideId]);

  useEffect(() => {
    if (driverRideId === null) return;
    let active = true;
    getDriverRide(driverRideId).then(
      (loaded) => {
        if (active) setRide(loaded);
      },
      (error: unknown) => {
        if (active) setFailure(error);
      },
    );
    return () => {
      active = false;
    };
  }, [driverRideId]);

  useSocketEvent<{ rideId: number }>("ride:updated", (event) => {
    if (event.rideId === driverRideId) void load();
  });
  // new requests and answers change the counts: BOOKING_REQUEST_RECEIVED and booking:updated
  useSocketEvent("booking:updated", () => void load());
  useSocketEvent<{ type: string }>("notification", (event) => {
    if (event.type === "BOOKING_REQUEST_RECEIVED") void load();
  });

  if (!ride) {
    return (
      <PageScroll>
        {failure ? (
          <>
            <Notice>{errorMessage(failure, tr)}</Notice>
            <Button title={tr("Try again", "حاول مجدداً")} secondary tone="teal" onPress={() => void load()} />
          </>
        ) : (
          <Txt size={14} color={palette.muted}>{tr("Loading…", "جارٍ التحميل…")}</Txt>
        )}
      </PageScroll>
    );
  }

  const counts = { pending: ride.counts.pending ?? 0, accepted: ride.counts.accepted ?? 0, onBoard: ride.counts.onBoard ?? 0 };
  const open = ride.status === "available" || ride.status === "full";
  const seatsLocked = counts.accepted + counts.onBoard > 0;

  const startEdit = () => {
    const before = draftOf(ride);
    setRideEdit({ rideId: ride.id, before, draft: before, onlySeats: seatsLocked, minSeats: seatsLocked ? ride.seatsTotal : 1, vehicleType: ride.vehicleType });
    setRidePlanFor("edit");
    setMessage("");
    go(seatsLocked ? "editRide" : "ridePickStart");
  };

  const askCancel = async () => {
    setBusy(true);
    setMessage("");
    try {
      setCancelling(await cancellationPreview(ride.id));
      setReason("");
      setMode("cancel");
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  const confirmCancel = async () => {
    if (reason === "") return;
    setBusy(true);
    try {
      await cancelRide(ride.id, reason);
      replaceWith("driverHome", tr("The ride was cancelled.", "تم إلغاء الرحلة."));
    } catch (error) {
      setMessage(errorMessage(error, tr));
      setBusy(false);
    }
  };

  const reasons = ([
    ["VEHICLE_PROBLEM", "Vehicle problem", "مشكلة في المركبة"],
    ["EMERGENCY", "Emergency", "حالة طارئة"],
    ["SCHEDULE_CHANGE", "Schedule change", "تغيّر الجدول"],
    ["OTHER", "Other", "سبب آخر"],
  ] as const).map(([value, en, ar]) => ({ value: value as DriverCancelReason | "", label: tr(en, ar) }));

  if (mode === "cancel" && cancelling) {
    return (
      <PageScroll>
        <Card>
          <Txt size={18} weight="800" color={palette.teal}>{tr("Cancel this ride?", "إلغاء هذه الرحلة؟")}</Txt>
          {cancelling.late ? (
            <Notice>
              {tr(
                `This is a late cancellation (less than 12 hours before departure). You will pay ${formatMoney(cancelling.compensationPerPassenger, tr)} to each accepted passenger (${cancelling.affectedPassengers}, ${formatMoney(cancelling.compensationTotal, tr)} in total), and they get their deposits back.`,
                `هذا إلغاء متأخر (قبل أقل من 12 ساعة من المغادرة). ستدفع ${formatMoney(cancelling.compensationPerPassenger, tr)} لكل راكب مقبول (${cancelling.affectedPassengers}، المجموع ${formatMoney(cancelling.compensationTotal, tr)})، ويستردون ودائعهم.`,
              )}
            </Notice>
          ) : (
            <Txt size={13} color={palette.muted}>
              {tr(
                `Free cancellation. ${cancelling.affectedPassengers} accepted passenger(s) get their deposits back and pending requests are released.`,
                `إلغاء مجاني. يسترد ${cancelling.affectedPassengers} راكب مقبول ودائعهم وتُحرَّر الطلبات المعلّقة.`,
              )}
            </Txt>
          )}
          <Txt size={13} weight="700">{tr("Why are you cancelling?", "ما سبب الإلغاء؟")}</Txt>
          <ChoiceChips options={reasons} value={reason} onSelect={(value) => setReason(value)} variant="chip" />
        </Card>
        {message ? <Notice>{message}</Notice> : null}
        <Button tone="teal" title={busy ? tr("Cancelling…", "جارٍ الإلغاء…") : tr("Cancel the ride", "إلغاء الرحلة")} disabled={busy || reason === ""} onPress={() => void confirmCancel()} />
        <Button title={tr("Keep the ride", "الإبقاء على الرحلة")} secondary tone="teal" onPress={() => { setMode("view"); setMessage(""); }} />
      </PageScroll>
    );
  }

  return (
    <PageScroll>
      {message ? <Notice>{message}</Notice> : null}
      <Card>
        <View style={{ flexDirection: rtl ? "row-reverse" : "row", justifyContent: "space-between", alignItems: "center" }}>
          <Chip label={rideStatusLabel(ride.status, tr)} tone={ride.status === "full" ? "amber" : "teal"} />
          <Txt size={13} weight="700" color={palette.teal}>{formatDateTime(ride.departureAt, rtl)}</Txt>
        </View>
        <RouteLine from={ride.start.address} to={ride.end.address} />
        {ride.stops.map((stop) => (
          <Txt key={stop.seq} size={12} color={palette.muted}>{tr(`Stop ${stop.seq}`, `المحطة ${stop.seq}`)}: {stop.address}</Txt>
        ))}
      </Card>
      <RideMap start={ride.start} end={ride.end} stops={ride.stops} route={ride.route} />
      <Card>
        <InfoRow><Txt size={13} color={palette.muted}>{tr("Distance and time", "المسافة والوقت")}</Txt><Txt size={14} weight="700">{ride.distanceKm.toFixed(1)} km · {ride.estDurationMin} {tr("min", "دقيقة")}</Txt></InfoRow>
        <InfoRow><Txt size={13} color={palette.muted}>{tr("Seats free", "المقاعد الشاغرة")}</Txt><Txt size={14} weight="700">{ride.seatsAvailable} / {ride.seatsTotal}</Txt></InfoRow>
        <InfoRow><Txt size={13} color={palette.muted}>{tr("Pending requests", "طلبات معلّقة")}</Txt><Txt size={14} weight="700">{counts.pending}</Txt></InfoRow>
        <InfoRow><Txt size={13} color={palette.muted}>{tr("Accepted passengers", "ركاب مقبولون")}</Txt><Txt size={14} weight="700">{counts.accepted + counts.onBoard}</Txt></InfoRow>
        {counts.pending > 0 ? <Button title={tr("Manage requests", "إدارة الطلبات")} secondary tone="teal" compact onPress={() => tabTo("requests")} /> : null}
      </Card>
      <StartRide ride={ride} onStarted={() => void load()} />
      <Passengers ride={ride} />
      <Button title={tr("Report a problem with this ride", "الإبلاغ عن مشكلة في هذه الرحلة")} secondary tone="teal" onPress={() => { setSupportCategory("ride_dispute"); setSupportBookingId(null); setSupportRideId(ride.id); go("support"); }} />
      {ride.status === "cancelled" ? <Notice>{tr("This ride was cancelled.", "تم إلغاء هذه الرحلة.")}</Notice> : null}
      {open ? (
        <View style={{ gap: 10 }}>
          <Button title={tr("Edit ride", "تعديل الرحلة")} secondary tone="teal" disabled={busy} onPress={startEdit} />
          <Button title={tr("Cancel ride", "إلغاء الرحلة")} secondary tone="teal" disabled={busy} onPress={() => void askCancel()} />
        </View>
      ) : null}
    </PageScroll>
  );
}
