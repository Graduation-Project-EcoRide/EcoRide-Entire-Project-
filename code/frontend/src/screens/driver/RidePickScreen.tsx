import type { Place } from "../../api/geo";
import { useRidePlan } from "../../driver/useRidePlan";
import { useLocale } from "../../i18n/LocaleContext";
import { LocationPicker } from "../../places/LocationPicker";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";

/** The pin colours of the ride map (RideMap): start green, stops orange, destination teal. */
const PIN = { start: "green", stop: "orange", end: "teal" } as const;

/**
 * Steps 1 and 2 of a ride (and a stop): a place chosen on the full-screen map. Start → destination → the route review;
 * a stop goes back to the route review. Back (the arrow or the phone's key) returns to the step before, which still
 * shows what was chosen there.
 */
export function RidePickScreen({ which }: { which: "start" | "end" | "stop" }) {
  const { tr } = useLocale();
  const { go, back } = useNavigation();
  const { rideStopAt } = useAppState();
  const { draft, setDraft } = useRidePlan();

  const stops = draft.stops.filter((stop): stop is Place => stop !== null);
  const markers = [
    ...(which !== "start" && draft.start ? [{ point: draft.start, title: tr("Start", "الانطلاق"), color: PIN.start }] : []),
    ...stops
      .map((stop, index) => ({ stop, index }))
      .filter(({ index }) => !(which === "stop" && index === rideStopAt))
      .map(({ stop, index }) => ({ point: stop, title: tr(`Stop ${index + 1}`, `المحطة ${index + 1}`), color: PIN.stop })),
    ...(which !== "end" && draft.end ? [{ point: draft.end, title: tr("Destination", "الوجهة"), color: PIN.end }] : []),
  ];

  if (which === "start") {
    return (
      <LocationPicker
        title={tr("Where does the ride start?", "من أين تنطلق الرحلة؟")}
        {...(draft.start ? { initialPoint: draft.start } : {})}
        otherMarkers={markers}
        confirmLabel={tr("Confirm start", "تأكيد الانطلاق")}
        onConfirm={(start) => {
          setDraft({ ...draft, start });
          go("ridePickEnd");
        }}
        onCancel={back}
      />
    );
  }

  if (which === "end") {
    return (
      <LocationPicker
        title={tr("Where does the ride end?", "أين تنتهي الرحلة؟")}
        {...(draft.end ? { initialPoint: draft.end } : draft.start ? { initialPoint: { lng: draft.start.lng, lat: draft.start.lat } } : {})}
        otherMarkers={markers}
        confirmLabel={tr("Confirm destination", "تأكيد الوجهة")}
        onConfirm={(end) => {
          setDraft({ ...draft, end });
          go("rideRoute");
        }}
        onCancel={back}
      />
    );
  }

  // a stop: the one being changed, or a new one, opening halfway between the start and the destination
  const current = rideStopAt !== null ? (draft.stops[rideStopAt] ?? null) : null;
  const middle = draft.start && draft.end ? { lng: (draft.start.lng + draft.end.lng) / 2, lat: (draft.start.lat + draft.end.lat) / 2 } : null;
  const initialPoint = current ?? middle;
  return (
    <LocationPicker
      title={tr("Where is the stop?", "أين المحطة؟")}
      {...(initialPoint ? { initialPoint } : {})}
      otherMarkers={markers}
      confirmLabel={tr("Confirm stop", "تأكيد المحطة")}
      onConfirm={(place) => {
        setDraft({ ...draft, stops: rideStopAt !== null && rideStopAt < draft.stops.length ? draft.stops.map((stop, at) => (at === rideStopAt ? place : stop)) : [...stops, place] });
        back();
      }}
      onCancel={back}
    />
  );
}
