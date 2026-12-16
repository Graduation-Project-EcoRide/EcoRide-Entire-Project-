import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Booking } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { formatMoney } from "../../api/format";
import { getDriverRide, type DriverRide } from "../../api/rides";
import { listRideBookings } from "../../api/requests";
import { dropOff, endRide, markArrived, markNoShow, markOnBoard } from "../../api/trips";
import { BookingChip, PersonLine } from "../../bookings";
import { RateTrip } from "../../payments";
import { Button, Card, Notice, PageScroll, Txt } from "../../components/primitives";
import { RideMap } from "../../components/RideMap";
import { stopTracking, startTracking, useTracker } from "../../driver/tracker";
import { useLocale } from "../../i18n/LocaleContext";
import { askTripPermission } from "../../places/location";
import { useServerData } from "../../realtime/useSocket";
import { SosButton } from "../../safety/SafetyBar";
import { palette } from "../../theme";

const NO_SHOW_WAIT_MS = 10 * 60 * 1000;

/** Straight-line metres, to put the passengers in the order the route reaches their pick-ups. */
function metres(a: { lng: number; lat: number }, b: { lng: number; lat: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

async function loadTrip(rideId: number): Promise<{ ride: DriverRide; people: Booking[] }> {
  const [ride, bookings] = await Promise.all([getDriverRide(rideId), listRideBookings(rideId)]);
  const people = bookings
    .filter((booking) => ["accepted", "on_board", "completed", "no_show"].includes(booking.status))
    .sort((a, b) => metres(ride.start, a.pickup) - metres(ride.start, b.pickup));
  return { ride, people };
}

/** One passenger of the trip and the next step for them: Arrived, then On board or No-show (10 minutes after), then Dropped off. */
function Passenger({ booking, onDone, onFailed }: { booking: Booking; onDone: (message?: string) => void; onFailed: (error: unknown) => void }) {
  const { tr } = useLocale();
  const tracker = useTracker();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const run = async (action: () => Promise<string | undefined>) => {
    setBusy(true);
    try {
      onDone(await action());
    } catch (error) {
      onFailed(error);
    }
    setBusy(false);
  };

  const arrived = async () => {
    const here = tracker.lastFix;
    if (!here) throw new ApiError(0, "NO_LOCATION_YET", null);
    await markArrived(booking.id, here);
    return undefined;
  };
  const noShowAt = booking.arrivedAt ? new Date(booking.arrivedAt).getTime() + NO_SHOW_WAIT_MS : null;

  return (
    <Card>
      <PersonLine person={booking.passenger} trailing={<BookingChip booking={booking} />} />
      <Txt size={12} color={palette.muted}>{booking.pickup.address} → {booking.dropoff.address}</Txt>
      {booking.status === "accepted" && !booking.arrivedAt ? <Button tone="teal" title={tr("Arrived at pick-up", "وصلت إلى نقطة الانطلاق")} disabled={busy} onPress={() => void run(arrived)} /> : null}
      {booking.status === "accepted" && booking.arrivedAt ? (
        <>
          <Button tone="teal" title={tr("On board", "صعد الراكب")} disabled={busy} onPress={() => void run(async () => { await markOnBoard(booking.id); return undefined; })} />
          <Button
            tone="teal"
            secondary
            title={noShowAt !== null && now < noShowAt ? tr(`No-show (in ${Math.ceil((noShowAt - now) / 60000)} min)`, `عدم حضور (بعد ${Math.ceil((noShowAt - now) / 60000)} د)`) : tr("No-show", "عدم حضور")}
            disabled={busy || (noShowAt !== null && now < noShowAt)}
            onPress={() => void run(async () => { await markNoShow(booking.id); return tr("Marked as a no-show. The deposit is yours.", "تم تسجيل عدم الحضور. العربون لك."); })}
          />
        </>
      ) : null}
      {booking.status === "on_board" ? (
        <Button
          tone="teal"
          title={tr("Dropped off", "تم إنزال الراكب")}
          disabled={busy}
          onPress={() => void run(async () => {
            const done = await dropOff(booking.id);
            const fare = formatMoney(done.fare, tr);
            return done.paid ? tr(`Dropped off. Fare ${fare}, paid from the wallet.`, `تم الإنزال. الأجرة ${fare} دُفعت من المحفظة.`) : tr(`Dropped off. Fare ${fare}, to be paid.`, `تم الإنزال. الأجرة ${fare} بانتظار الدفع.`);
          })}
        />
      ) : null}
      {booking.status === "completed" && booking.fare ? <Txt size={13} weight="700">{tr("Fare", "الأجرة")}: {formatMoney(booking.fare, tr)}</Txt> : null}
    </Card>
  );
}

/**
 * The driver's active ride (UC-26, FR16): the map with the driver's position, the distance driven, and each passenger in pick-up
 * order with the next step. The GPS keeps going while the ride is in progress (it starts again if the app was restarted). End ride
 * asks first and names who never boarded (they are cancelled and their deposits released).
 */
export function ActiveRide({ rideId }: { rideId: number }) {
  const { tr, rtl } = useLocale();
  const tracker = useTracker();
  const { data, reload, setData } = useServerData(() => loadTrip(rideId), { events: ["booking:updated", "ride:updated"] });
  const [message, setMessage] = useState("");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState(false);

  // the GPS of a ride in progress after the app was restarted (not of one that has ended)
  const inProgress = data?.ride.status === "in_progress";
  useEffect(() => {
    if (!inProgress || tracker.rideId === rideId) return;
    let active = true;
    askTripPermission().then((permission) => {
      if (active && permission.foreground) void startTracking(rideId, permission.background);
    }, () => undefined);
    return () => {
      active = false;
    };
  }, [rideId, tracker.rideId, inProgress]);

  const done = (text?: string) => {
    setMessage(text ?? "");
    void reload();
  };
  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === "TOO_FAR_FROM_PICKUP") {
      const distance = (error.details as { distanceM?: number } | null)?.distanceM;
      setMessage(tr(`You are ${distance ?? "?"} m from the pick-up. Come within 150 m.`, `أنت على بعد ${distance ?? "?"} م من نقطة الانطلاق. اقترب إلى 150 م.`));
    } else setMessage(errorMessage(error, tr));
  };

  if (!data) return <PageScroll><Txt size={14} color={palette.muted}>{tr("Loading…", "جارٍ التحميل…")}</Txt></PageScroll>;
  const { ride, people } = data;
  const neverBoarded = people.filter((booking) => booking.status === "accepted");

  const end = async () => {
    setBusy(true);
    try {
      const summary = await endRide(ride.id);
      // the ended ride first, so the GPS is not started again for it
      setData({ ride: summary.ride, people });
      await stopTracking();
      setConfirmEnd(false);
      setMessage(tr(`The ride ended: ${summary.actualKm.toFixed(1)} km, ${summary.fares.length} fare(s).`, `انتهت الرحلة: ${summary.actualKm.toFixed(1)} كم، ${summary.fares.length} أجرة.`));
      await reload();
    } catch (error) {
      failed(error);
    }
    setBusy(false);
  };

  return (
    <PageScroll>
      <View>
        <Txt size={23} weight="800" color="accent">{tr("Active ride", "الرحلة الجارية")}</Txt>
        <Txt size={13} color={palette.muted}>
          {(tracker.km !== null ? tr(`${tracker.km.toFixed(1)} km driven`, `${tracker.km.toFixed(1)} كم مقطوعة`) : tr("Waiting for the GPS…", "بانتظار نظام تحديد المواقع…")) +
            (tracker.mode === "foreground" ? tr(" · keep EcoRide open", " · أبقِ EcoRide مفتوحاً") : "")}
        </Txt>
      </View>
      <RideMap start={ride.start} end={ride.end} stops={ride.stops} route={ride.route} live={tracker.lastFix} height={280} />
      {ride.status === "in_progress" ? <SosButton rideId={ride.id} position={tracker.lastFix} /> : null}
      {message ? <Notice>{message}</Notice> : null}
      {people.map((booking) => (
        <Passenger key={booking.id} booking={booking} onDone={done} onFailed={failed} />
      ))}
      {ride.status === "in_progress" ? (
        confirmEnd ? (
          <Card>
            <Txt size={16} weight="800" color="accent">{tr("End the ride?", "إنهاء الرحلة؟")}</Txt>
            {neverBoarded.length > 0 ? (
              <Notice>{tr(`Never boarded, will be cancelled: ${neverBoarded.map((b) => b.passenger?.fullName ?? "—").join(", ")}.`, `لم يصعدوا وسيتم إلغاء حجوزاتهم: ${neverBoarded.map((b) => b.passenger?.fullName ?? "—").join("، ")}.`)}</Notice>
            ) : null}
            <Button tone="teal" title={busy ? tr("Ending…", "جارٍ الإنهاء…") : tr("End ride", "إنهاء الرحلة")} disabled={busy} onPress={() => void end()} />
            <Button tone="teal" secondary title={tr("Keep driving", "متابعة القيادة")} disabled={busy} onPress={() => setConfirmEnd(false)} />
          </Card>
        ) : (
          <Button tone="teal" title={tr("End ride", "إنهاء الرحلة")} onPress={() => setConfirmEnd(true)} />
        )
      ) : (
        <>
          <Txt size={14} weight="700" style={{ textAlign: rtl ? "right" : "left" }}>{tr("This ride has ended.", "انتهت هذه الرحلة.")}</Txt>
          {/* the rating right after the trip (docs/DRIVER_UI_PLAN.md): every passenger whose fare is paid; cash fares are rated later from Activity */}
          {people
            .filter((booking) => booking.status === "completed" && booking.paymentStatus === "paid" && booking.rating.given == null)
            .map((booking) => (
              <Card key={`rate-${booking.id}`}>
                <RateTrip bookingId={booking.id} name={booking.passenger?.fullName ?? "—"} onRated={() => void reload()} />
              </Card>
            ))}
        </>
      )}
    </PageScroll>
  );
}
