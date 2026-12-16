import { View } from "react-native";
import { PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { PendingRatings } from "../../payments";
import { palette } from "../../theme";
import { DriverHistory } from "../shared/HistoryScreen";

/**
 * The driver's Activity tab (docs/DRIVER_UI_PLAN.md): the trips waiting for a rating, rated here, then the rides driven.
 * It took the place of the driver's Map tab and of the Ride history row in Settings.
 */
export function ActivityScreen() {
  const { tr } = useLocale();
  return (
    <PageScroll>
      <View>
        <Txt size={24} weight="800" color="accent">{tr("Activity", "النشاط")}</Txt>
        <Txt size={14} color={palette.muted}>{tr("Your past rides and ratings", "رحلاتك السابقة وتقييماتك")}</Txt>
      </View>
      <PendingRatings title={["Waiting for your rating", "بانتظار تقييمك"]} />
      <SectionTitle title={tr("Rides you drove", "الرحلات التي قدتها")} />
      <DriverHistory />
    </PageScroll>
  );
}
