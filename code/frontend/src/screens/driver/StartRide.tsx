import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { errorMessage } from "../../api/errors";
import { formatTime } from "../../api/format";
import type { DriverRide } from "../../api/rides";
import { startRide } from "../../api/trips";
import { Button, Card, Notice, Txt } from "../../components/primitives";
import { startTracking } from "../../driver/tracker";
import { useLocale } from "../../i18n/LocaleContext";
import { askTripPermission } from "../../places/location";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";

const MINUTE = 60_000;

/** The time now, redrawn every 30 seconds (the start window opens and closes while the screen is open). */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Starting the ride (UC-26, FR16): allowed from 15 minutes before to 30 minutes after the departure with at least one accepted passenger;
 * otherwise the button says why. It asks for the location "all the time" first (the position keeps going to the passengers when the phone
 * is locked), then starts the ride and the GPS, and opens the active ride. An in-progress ride offers its active-ride screen instead.
 */
export function StartRide({ ride, onStarted }: { ride: DriverRide; onStarted: () => void }) {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [needsSettings, setNeedsSettings] = useState(false);

  if (ride.status === "in_progress") {
    return <Button tone="teal" title={tr("Open the active ride", "فتح الرحلة الجارية")} onPress={() => go("activeRide")} />;
  }
  if (ride.status !== "available" && ride.status !== "full") return null;

  const departure = new Date(ride.departureAt).getTime();
  const opens = departure - 15 * MINUTE;
  const closes = departure + 30 * MINUTE;
  const accepted = (ride.counts.accepted ?? 0) > 0;
  const reason = !accepted
    ? tr("You can start once a passenger is accepted.", "يمكنك البدء بعد قبول راكب.")
    : now < opens
      ? tr(`You can start from ${formatTime(new Date(opens).toISOString(), rtl)} (15 minutes before departure).`, `يمكنك البدء من ${formatTime(new Date(opens).toISOString(), rtl)} (قبل المغادرة بـ15 دقيقة).`)
      : now > closes
        ? tr("The time to start this ride has passed.", "انتهى وقت بدء هذه الرحلة.")
        : null;

  const start = async () => {
    setBusy(true);
    setMessage("");
    setNeedsSettings(false);
    const permission = await askTripPermission();
    if (!permission.background) {
      setMessage(
        tr(
          'Your passengers follow you on the map during the ride, also when the phone is locked. Allow the location "All the time" in the phone settings, then start again.',
          'يتابعك ركابك على الخريطة أثناء الرحلة حتى عند قفل الهاتف. اسمح بالموقع "طوال الوقت" من إعدادات الهاتف ثم ابدأ مجدداً.',
        ),
      );
      setNeedsSettings(true);
      setBusy(false);
      return;
    }
    try {
      await startRide(ride.id, true);
      await startTracking(ride.id, true);
      onStarted();
      go("activeRide");
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  return (
    <Card>
      <Txt size={16} weight="800" color="accent">{tr("Ready to go?", "جاهز للانطلاق؟")}</Txt>
      {reason ? <Txt size={13} color={palette.muted}>{reason}</Txt> : null}
      {message ? <Notice>{message}</Notice> : null}
      {needsSettings ? <Button title={tr("Open phone settings", "فتح إعدادات الهاتف")} secondary tone="teal" onPress={() => void Linking.openSettings()} /> : null}
      <Button tone="teal" title={busy ? tr("Starting…", "جارٍ البدء…") : tr("Start ride", "بدء الرحلة")} disabled={busy || reason !== null} onPress={() => void start()} />
    </Card>
  );
}
