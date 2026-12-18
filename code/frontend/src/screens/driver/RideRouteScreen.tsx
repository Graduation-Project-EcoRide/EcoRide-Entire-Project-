import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { Place } from "../../api/geo";
import { errorMessage } from "../../api/errors";
import { estimateFare, formatMoney, maxPassengerShare } from "../../api/format";
import { Button, Notice, Txt } from "../../components/primitives";
import { RideMap } from "../../components/RideMap";
import { AppIcon } from "../../components/shared";
import { MAX_RIDE_STOPS } from "../../constants";
import { useDriverProfile } from "../../driver/useDriverProfile";
import { useRidePlan } from "../../driver/useRidePlan";
import { useLocale } from "../../i18n/LocaleContext";
import { usePlannedRoute } from "../../places/usePlannedRoute";
import { usePublicSettings } from "../../settings/SettingsContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette, radius } from "../../theme";

/**
 * Step 3 of a ride: the road route on the full map (`POST /geo/route`), the places in order, the distance, the time and the
 * estimated fare. Stops are added, changed and removed here (each one chosen on the map, at most 5). While the route loads
 * the map shows the pins; when routing fails it shows the pins and the reason, never a straight line. Continue opens the
 * details (departure and seats) once the route is known.
 */
export function RideRouteScreen() {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { rideEdit, setRideStopAt } = useAppState();
  const { draft, setDraft, forEdit } = useRidePlan();
  const { profile } = useDriverProfile();
  const settings = usePublicSettings();

  const stops = draft.stops.filter((stop): stop is Place => stop !== null);
  const chosen = draft.start && draft.end ? [draft.start, ...stops, draft.end] : null;
  const planned = usePlannedRoute(chosen);
  const vehicleType = forEdit ? rideEdit?.vehicleType : profile?.vehicle.type;
  const rate = vehicleType ? settings?.ratesPerKm[vehicleType] : undefined;
  const row = rtl ? { flexDirection: "row-reverse" as const } : null;

  const pickStop = (index: number | null) => {
    setRideStopAt(index);
    go("ridePickStop");
  };

  const placeRow = (key: string, icon: "radio-button-on" | "ellipse" | "flag", color: string, label: string, place: Place, actions?: ReactNode) => (
    <View key={key} style={[styles.place, row]}>
      <AppIcon name={icon} color={color} size={16} />
      <View style={{ flex: 1 }}>
        <Txt size={11} weight="700" color={palette.muted}>{label}</Txt>
        <Txt size={13} numberOfLines={2}>{place.address}</Txt>
      </View>
      {actions}
    </View>
  );

  return (
    <View style={styles.screen}>
      <RideMap start={draft.start} end={draft.end} stops={stops} {...(planned.route ? { route: planned.route.coordinates } : {})} height="fill" interactive />
      <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
        {draft.start ? placeRow("start", "radio-button-on", palette.green, tr("Start", "الانطلاق"), draft.start) : null}
        {stops.map((stop, index) =>
          placeRow(
            `stop-${index}-${stop.lng},${stop.lat}`, "ellipse",
            palette.accentOrange,
            tr(`Stop ${index + 1}`, `المحطة ${index + 1}`),
            stop,
            <View style={[styles.actions, row]}>
              <Pressable accessibilityRole="button" accessibilityLabel={tr(`Change stop ${index + 1}`, `تغيير المحطة ${index + 1}`)} onPress={() => pickStop(index)} style={styles.action}>
                <AppIcon name="create-outline" color={palette.teal} size={20} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tr(`Remove stop ${index + 1}`, `إزالة المحطة ${index + 1}`)}
                onPress={() => setDraft({ ...draft, stops: stops.filter((_, at) => at !== index) })}
                style={styles.action}
              >
                <AppIcon name="close-circle-outline" color={palette.danger} size={20} />
              </Pressable>
            </View>,
          ),
        )}
        {draft.end ? placeRow("end", "flag", palette.teal, tr("Destination", "الوجهة"), draft.end) : null}
        {stops.length < MAX_RIDE_STOPS ? <Button title={tr("Add a stop (optional)", "إضافة محطة (اختياري)")} secondary tone="teal" compact onPress={() => pickStop(null)} /> : null}

        {chosen === null ? (
          <Txt size={13} color={palette.muted}>{tr("Choose the start and the destination to see the route.", "اختر الانطلاق والوجهة لعرض المسار.")}</Txt>
        ) : planned.error ? (
          // the pins only: no straight line stands in for a route that could not be found
          <Notice>{errorMessage(planned.error, tr)}</Notice>
        ) : planned.route === null ? (
          <View style={[styles.route, row]}>
            <ActivityIndicator color={palette.teal} />
            <Txt size={13} color={palette.muted}>{tr("Finding the route…", "جارٍ إيجاد المسار…")}</Txt>
          </View>
        ) : (
          <View style={[styles.route, row]}>
            <AppIcon name="navigate-outline" color={palette.teal} size={22} />
            <View style={{ flex: 1 }}>
              <Txt size={13} weight="700">{planned.route.distanceKm.toFixed(1)} km · {planned.route.durationMin} {tr("min", "دقيقة")}</Txt>
              {rate ? (
                <Txt size={12} color={palette.muted}>
                  {tr("Energy cost of the route", "تكلفة الطاقة للمسار")}: {formatMoney(estimateFare(rate, planned.route.distanceKm), tr)} · {tr("you share it with your passengers; one passenger riding all of it pays at most", "تتقاسمها مع ركابك؛ الراكب الذي يقطع المسار كله يدفع بحد أقصى")} {formatMoney(maxPassengerShare(rate, planned.route.distanceKm), tr)}
                </Txt>
              ) : null}
            </View>
          </View>
        )}
        <Button tone="teal" title={tr("Continue", "متابعة")} disabled={planned.route === null} onPress={() => go(forEdit ? "editRide" : "offerRide")} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  panel: { flexGrow: 0, maxHeight: "55%", backgroundColor: palette.white, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  panelContent: { gap: 10, padding: 16 },
  place: { flexDirection: "row", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", gap: 4 },
  action: { minWidth: 40, minHeight: 40, alignItems: "center", justifyContent: "center" },
  route: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: radius.medium, backgroundColor: palette.tealWash },
});
