import { useLocale } from "../../i18n/LocaleContext";
import { LocationPicker } from "../../places/LocationPicker";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";

/** The pin colours of the ride map (RideMap): the pick-up like a start, the drop-off like a destination. */
const PIN = { pickup: "green", dropoff: "teal" } as const;

/**
 * Steps 1 and 2 of a ride search (docs/Archive/PASSENGER_UI_PLAN.md): the pick-up, then the drop-off, each chosen on the full-screen map
 * (the driver's picker, in the passenger's green). The drop-off goes on to Find a ride (the day and the results); a place changed
 * from Find a ride returns there. Back returns to the step before, which still shows what was chosen there. A new place clears
 * the last results: they were for the old places.
 */
export function SearchPickScreen({ which }: { which: "pickup" | "dropoff" }) {
  const { tr } = useLocale();
  const { go, back, history } = useNavigation();
  const { rideSearch, setRideSearch, setSearchResult } = useAppState();
  const { pickup, dropoff } = rideSearch;
  // opened from Find a ride to change one place: confirming returns there instead of opening it again
  const fromResults = history[history.length - 1] === "rides";

  if (which === "pickup") {
    return (
      <LocationPicker
        title={tr("Where should the driver pick you up?", "من أين يقلّك السائق؟")}
        {...(pickup ? { initialPoint: pickup } : {})}
        otherMarkers={dropoff ? [{ point: dropoff, title: tr("Drop-off", "الوجهة"), color: PIN.dropoff }] : []}
        confirmLabel={tr("Confirm pick-up", "تأكيد نقطة الانطلاق")}
        onConfirm={(place) => {
          if (place.lng !== pickup?.lng || place.lat !== pickup?.lat) setSearchResult(null);
          setRideSearch({ ...rideSearch, pickup: place });
          if (fromResults) back();
          else go("searchDropOff");
        }}
        onCancel={back}
      />
    );
  }

  return (
    <LocationPicker
      title={tr("Where are you going?", "إلى أين تذهب؟")}
      {...(dropoff ? { initialPoint: dropoff } : pickup ? { initialPoint: { lng: pickup.lng, lat: pickup.lat } } : {})}
      otherMarkers={pickup ? [{ point: pickup, title: tr("Pick-up", "الانطلاق"), color: PIN.pickup }] : []}
      confirmLabel={tr("Confirm drop-off", "تأكيد الوجهة")}
      onConfirm={(place) => {
        if (place.lng !== dropoff?.lng || place.lat !== dropoff?.lat) setSearchResult(null);
        setRideSearch({ ...rideSearch, dropoff: place });
        if (fromResults) back();
        else go("rides");
      }}
      onCancel={back}
    />
  );
}
