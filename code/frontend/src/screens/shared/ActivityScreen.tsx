import { View } from "react-native";
import { PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { PendingRatings } from "../../payments";
import { useSession } from "../../state/SessionContext";
import { palette } from "../../theme";
import { DriverHistory, PassengerHistory } from "./HistoryScreen";

/**
 * The Activity tab, for both roles (docs/Archive/DRIVER_UI_PLAN.md, docs/Archive/PASSENGER_UI_PLAN.md): the trips waiting for a rating, rated
 * here, then the rides driven (driver) or the trips taken (passenger). It replaced the Map tab and the Ride history screen.
 */
export function ActivityScreen() {
  const { tr } = useLocale();
  const { isDriver } = useSession();
  return (
    <PageScroll>
      <View>
        <Txt size={24} weight="800" color="accent">{tr("Activity", "النشاط")}</Txt>
        <Txt size={14} color={palette.muted}>{tr("Your past rides and ratings", "رحلاتك السابقة وتقييماتك")}</Txt>
      </View>
      <PendingRatings title={["Waiting for your rating", "بانتظار تقييمك"]} />
      <SectionTitle title={isDriver ? tr("Rides you drove", "الرحلات التي قدتها") : tr("Your trips", "رحلاتك")} />
      {isDriver ? <DriverHistory /> : <PassengerHistory />}
    </PageScroll>
  );
}
