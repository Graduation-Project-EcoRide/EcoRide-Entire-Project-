import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { searchRides, type SearchItem } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { toDateOnly } from "../../api/format";
import type { Place } from "../../api/geo";
import { Button, Card, Notice, PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { DateTimeField } from "../../components/DateTimeField";
import { RideCard } from "../../components/RideCard";
import { RideMap } from "../../components/RideMap";
import { AppIcon } from "../../components/shared";
import { palette, radius } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { usePlannedRoute } from "../../places/usePlannedRoute";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import type { ScreenId } from "../../types";

/** The wider search (F55), in the backend's order: near the pick-up, near the drop-off, then the closest routes. */
const NEARBY_GROUPS = [
  { type: "pickup", title: ["Passing near your pick-up", "تمر قرب نقطة انطلاقك"] },
  { type: "dropoff", title: ["Passing near your drop-off", "تمر قرب وجهتك"] },
  { type: "route", title: ["Other rides close to your route", "رحلات أخرى قريبة من مسارك"] },
] as const;

/**
 * Find a ride (FR07, UC-03), step 3 of the search (docs/Archive/PASSENGER_UI_PLAN.md): the pick-up and the drop-off chosen on the map,
 * with the road route between them, each one changed on the map again; a day and time from now to 7 days ahead (the same sheet as
 * the driver's departure); then the rides that pass near both, that whole day, the nearest to the chosen time first. When none does, the closest rides going the passenger's way (F55), grouped as the backend orders them. The route is only
 * a preview of the passenger's own trip: the search itself matches the places, not this line.
 */
export function RidesScreen() {
  const { tr, rtl } = useLocale();
  const { go, showNotice } = useNavigation();
  const { rideSearch, setRideSearch, searchResult, setSearchResult, setSelectedRide } = useAppState();
  const [searching, setSearching] = useState(false);
  const [today] = useState(() => new Date());
  const { pickup, dropoff } = rideSearch;
  const planned = usePlannedRoute(pickup && dropoff ? [pickup, dropoff] : null);
  const row = rtl ? { flexDirection: "row-reverse" as const } : null;
  // the search covers the whole day (the backend takes a date only); the chosen time orders that day's rides, nearest first
  const lastDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7, 23, 55);
  const target = rideSearch.date?.getTime();
  const byTime = <T extends SearchItem>(items: T[]) =>
    target === undefined ? items : [...items].sort((a, b) => Math.abs(Date.parse(a.departureAt) - target) - Math.abs(Date.parse(b.departureAt) - target));

  const doSearch = async () => {
    if (!pickup || !dropoff) {
      showNotice(tr("Choose both pick-up and drop-off locations first.", "اختر موقعي الانطلاق والوجهة أولاً."));
      return;
    }
    setSearching(true);
    try {
      const found = await searchRides({ pickup, dropoff, date: toDateOnly(rideSearch.date ?? today) });
      setSearchResult({ ...found, pickup, dropoff });
      showNotice("");
    } catch (error) {
      showNotice(errorMessage(error, tr));
    }
    setSearching(false);
  };

  const openRide = (item: SearchItem) => {
    setSelectedRide(item);
    go("rideDetail");
  };

  // one place of the search: tapping it opens the map to change it
  const placeRow = (target: ScreenId, icon: "radio-button-on" | "flag", color: string, label: string, place: Place | null, choose: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={place ? `${label}: ${place.address}` : choose}
      onPress={() => go(target)}
      style={({ pressed }) => [styles.place, row, pressed && { opacity: 0.7 }]}
    >
      <AppIcon name={icon} color={color} size={16} />
      <View style={{ flex: 1 }}>
        <Txt size={11} weight="700" color={palette.muted}>{label}</Txt>
        <Txt size={14} weight={place ? "600" : "700"} color={place ? palette.text : palette.green} numberOfLines={2}>{place ? place.address : choose}</Txt>
      </View>
      <AppIcon name={place ? "create-outline" : rtl ? "chevron-back" : "chevron-forward"} color={palette.green} size={20} />
    </Pressable>
  );

  return (
    <PageScroll>
      {pickup || dropoff ? <RideMap start={pickup} end={dropoff} {...(planned.route ? { route: planned.route.coordinates } : {})} height={200} /> : null}
      <Card>
        {placeRow("searchPickUp", "radio-button-on", palette.green, tr("Pick-up", "الانطلاق"), pickup, tr("Choose the pick-up on the map", "اختر نقطة الانطلاق على الخريطة"))}
        <View style={styles.divider} />
        {placeRow("searchDropOff", "flag", palette.teal, tr("Drop-off", "الوجهة"), dropoff, tr("Choose the drop-off on the map", "اختر الوجهة على الخريطة"))}
        {pickup && dropoff ? (
          planned.error ? (
            <Notice>{errorMessage(planned.error, tr)}</Notice>
          ) : planned.route === null ? (
            <View style={[styles.route, row]}>
              <ActivityIndicator color={palette.green} />
              <Txt size={13} color={palette.muted}>{tr("Finding the route…", "جارٍ إيجاد المسار…")}</Txt>
            </View>
          ) : (
            <View style={[styles.route, row]}>
              <AppIcon name="navigate-outline" color={palette.green} size={20} />
              <Txt size={13} weight="700">{tr("Your trip", "رحلتك")}: {planned.route.distanceKm.toFixed(1)} km · {planned.route.durationMin} {tr("min", "دقيقة")}</Txt>
            </View>
          )
        ) : null}
      </Card>
      <Card>
        <DateTimeField
          label={tr("Day and time", "اليوم والوقت")}
          value={rideSearch.date}
          onChange={(date) => setRideSearch({ ...rideSearch, date })}
          placeholder={tr("Today, any time", "اليوم، أي وقت")}
          minimumDate={today}
          maximumDate={lastDay}
        />
        <Button
          title={searching ? tr("Searching…", "جارٍ البحث…") : tr("Search rides", "ابحث عن رحلات")}
          onPress={() => void doSearch()}
          disabled={searching}
          icon={<AppIcon name="search-outline" color={palette.white} size={18} />}
        />
      </Card>
      {searchResult ? (
        <>
          <SectionTitle title={tr("Matching rides", "الرحلات المطابقة")} />
          {searchResult.rides.length === 0 ? (
            <Card>
              <Txt size={15} weight="700">{tr("No ride passes near both of your points that day", "لا توجد رحلة تمر قرب نقطتيك في ذلك اليوم")}</Txt>
              <Txt size={13} color={palette.muted}>
                {searchResult.alternativeTimes.length > 0 || searchResult.nearby.length > 0
                  ? tr("Here are the closest rides going your way. Each one says how far you walk to board it and from where it leaves you.", "هذه أقرب الرحلات في اتجاهك. تبيّن كل رحلة المسافة التي تمشيها لتركبها ومن حيث تنزل منها.")
                  : tr("No ride goes your way in the next 7 days. Try another day, or move the pick-up or drop-off.", "لا توجد رحلة في اتجاهك خلال الأيام السبعة القادمة. جرّب يوماً آخر أو غيّر نقطة الانطلاق أو الوجهة.")}
              </Txt>
            </Card>
          ) : null}
          {byTime(searchResult.rides).map((item) => (
            <RideCard key={item.rideId} item={item} onOpen={() => openRide(item)} />
          ))}
          {searchResult.rides.length === 0 && searchResult.alternativeTimes.length > 0 ? (
            <>
              <SectionTitle title={tr("Your exact route, another day", "مسارك نفسه في يوم آخر")} />
              {searchResult.alternativeTimes.map((item) => <RideCard key={item.rideId} item={item} onOpen={() => openRide(item)} />)}
            </>
          ) : null}
          {NEARBY_GROUPS.map(({ type, title }) => {
            const group = searchResult.nearby.filter((item) => item.matchType === type);
            if (group.length === 0) return null;
            return (
              <View key={type} style={{ gap: 12 }}>
                <SectionTitle title={tr(title[0], title[1])} />
                {byTime(group).map((item) => <RideCard key={item.rideId} item={item} onOpen={() => openRide(item)} />)}
              </View>
            );
          })}
        </>
      ) : (
        <Card style={styles.emptyCard}>
          <View style={styles.emptyIcon}>
            <AppIcon name="navigate-outline" color={palette.green} size={25} />
          </View>
          <Txt size={17} weight="700">{tr("Your next shared trip starts here", "تبدأ رحلتك المشتركة التالية هنا")}</Txt>
          <Txt size={13} color={palette.muted}>{tr("Choose both locations and a day to see the rides that match.", "اختر الموقعين واليوم لعرض الرحلات المطابقة.")}</Txt>
        </Card>
      )}
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  divider: { height: 1, backgroundColor: palette.line },
  route: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: radius.medium, backgroundColor: palette.greenWash },
  emptyCard: {
    alignItems: "center",
    paddingVertical: 28,
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: palette.greenSoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
