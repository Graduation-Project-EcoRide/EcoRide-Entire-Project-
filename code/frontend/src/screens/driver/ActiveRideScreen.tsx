import { PageScroll, Txt } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { palette } from "../../theme";
import { ActiveRide } from "./ActiveRide";

/** The driver's ride in progress, opened from Start ride, My ride or the Driver home banner (`driverRideId`). */
export function ActiveRideScreen() {
  const { tr } = useLocale();
  const { driverRideId } = useAppState();
  if (driverRideId === null) {
    return (
      <PageScroll>
        <Txt size={14} color={palette.muted}>{tr("No ride is in progress.", "لا توجد رحلة جارية.")}</Txt>
      </PageScroll>
    );
  }
  return <ActiveRide key={driverRideId} rideId={driverRideId} />;
}
