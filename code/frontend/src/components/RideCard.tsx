import { StyleSheet, View } from "react-native";
import type { SearchItem } from "../api/bookings";
import { formatDateTime, formatDistance } from "../api/format";
import { fareRangeText, PersonLine } from "../bookings";
import { useLocale } from "../i18n/LocaleContext";
import { palette, radius } from "../theme";
import { Button, Card, Chip, RouteLine, Txt } from "./primitives";
import { shared } from "./sharedStyles";
import { AppIcon } from "./shared";

/**
 * One ride found by the search (FR07): the driver, the vehicle type, when it leaves, the seats left and the fare for the passenger's own
 * part. A ride of the wider search (F55, not near both points) also says how far the passenger walks to board it and from where it
 * leaves them.
 */
export function RideCard({ item, onOpen }: { item: SearchItem; onOpen: () => void }) {
  const { rtl, tr } = useLocale();
  return (
    <Card>
      <View style={[shared.rideTop, rtl && { flexDirection: "row-reverse" }]}>
        <PersonLine person={item.driver} />
        <Chip label={item.vehicle.type === "electric" ? tr("Electric", "كهربائية") : tr("Hybrid", "هجينة")} />
      </View>
      <Txt size={12} weight="600" color={palette.muted}>{formatDateTime(item.departureAt, rtl)}</Txt>
      <RouteLine from={item.startAddress} to={item.endAddress} />
      {item.matchType !== "exact" ? (
        <View style={[styles.walk, rtl && { flexDirection: "row-reverse" }]}>
          <AppIcon name="walk-outline" color={palette.warning} size={16} />
          <Txt size={12} color={palette.warning} style={{ flex: 1 }}>
            {tr(
              `${formatDistance(item.pickupDistanceM, tr)} from your pick-up · ${formatDistance(item.dropoffDistanceM, tr)} from your drop-off`,
              `${formatDistance(item.pickupDistanceM, tr)} من نقطة انطلاقك · ${formatDistance(item.dropoffDistanceM, tr)} من وجهتك`,
            )}
          </Txt>
        </View>
      ) : null}
      <View style={[styles.rideBottom, rtl && { flexDirection: "row-reverse" }]}>
        <View>
          <Txt size={23} weight="800" color="accent">{fareRangeText(item.fareRange, tr)}</Txt>
          <Txt size={11} color={palette.muted}>{tr(`Seats left ${item.seatsAvailable}`, `المقاعد المتبقية ${item.seatsAvailable}`)}</Txt>
        </View>
        <Button title={tr("View ride", "عرض الرحلة")} compact onPress={onOpen} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  walk: { flexDirection: "row", alignItems: "center", gap: 6, padding: 8, borderRadius: radius.small, backgroundColor: palette.warningSoft },
  rideBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.line,
  },
});
