import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { searchRides, type SearchItem } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { toDateOnly } from "../../api/format";
import { Button, Card, PageScroll, SectionTitle, Txt } from "../../components/primitives";
import { DateTimeField } from "../../components/DateTimeField";
import { RideCard } from "../../components/RideCard";
import { AppIcon } from "../../components/shared";
import { palette } from "../../theme";
import { useLocale } from "../../i18n/LocaleContext";
import { PlaceField } from "../../places/PlaceField";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Find a ride (FR07, UC-03): the pick-up and drop-off on the map search, a day from today to 7 days ahead, and the rides that pass near both. */
export function RidesScreen() {
  const { tr } = useLocale();
  const { go, showNotice } = useNavigation();
  const { rideSearch, setRideSearch, searchResult, setSearchResult, setSelectedRide } = useAppState();
  const [searching, setSearching] = useState(false);
  const [today] = useState(() => new Date());

  const doSearch = async () => {
    const { pickup, dropoff } = rideSearch;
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

  return (
    <PageScroll>
      <View>
        <Txt size={24} weight="800" color="accent">{tr("Find a ride", "ابحث عن رحلة")}</Txt>
        <Txt size={14} color={palette.muted}>{tr("Share a scheduled trip and save together.", "شارك رحلة مجدولة ووفروا معاً.")}</Txt>
      </View>
      <Card>
        <PlaceField label={tr("Pick-up location", "موقع الانطلاق")} value={rideSearch.pickup} onChange={(pickup) => setRideSearch({ ...rideSearch, pickup })} />
        <PlaceField label={tr("Drop-off location", "الوجهة")} value={rideSearch.dropoff} onChange={(dropoff) => setRideSearch({ ...rideSearch, dropoff })} />
        <DateTimeField
          label={tr("Day", "اليوم")}
          value={rideSearch.date}
          onChange={(date) => setRideSearch({ ...rideSearch, date })}
          placeholder={tr("Today", "اليوم")}
          minimumDate={today}
          maximumDate={new Date(today.getTime() + 7 * DAY_MS)}
          dateOnly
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
              <Txt size={15} weight="700">{tr("No rides found", "لا توجد رحلات")}</Txt>
              <Txt size={13} color={palette.muted}>
                {searchResult.alternativeTimes.length > 0
                  ? tr("Nothing on that day. These rides on the same route leave later:", "لا شيء في ذلك اليوم. هذه رحلات على المسار نفسه تغادر لاحقاً:")
                  : tr("Try another day, or move the pick-up or drop-off a little.", "جرّب يوماً آخر أو غيّر موقع الانطلاق أو الوجهة قليلاً.")}
              </Txt>
            </Card>
          ) : null}
          {searchResult.rides.map((item) => (
            <RideCard key={item.rideId} item={item} onOpen={() => openRide(item)} />
          ))}
          {searchResult.rides.length === 0 ? searchResult.alternativeTimes.map((item) => <RideCard key={item.rideId} item={item} onOpen={() => openRide(item)} />) : null}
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
