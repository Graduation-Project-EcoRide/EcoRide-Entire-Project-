import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { errorMessage } from "../api/errors";
import { searchPlaces, type Place } from "../api/geo";
import { Field, Notice, Txt } from "../components/primitives";
import { AppIcon } from "../components/shared";
import { useLocale } from "../i18n/LocaleContext";
import { palette, radius } from "../theme";
import { currentPlace } from "./location";

const MIN_CHARACTERS = 3;
const DEBOUNCE_MS = 400;

/**
 * A place on the map (UC-13): the user types, suggestions in the app's language appear after 3 characters (the search is
 * asked 400 ms after the last key), and choosing one stores `{ address, lng, lat }`. "Use my location" fills it with the
 * phone's position (`locate` false hides it, for the map picker that has its own button). Typing again clears the choice.
 * `onRemove` shows a remove button (a stop).
 */
export function PlaceField({
  label,
  value,
  onChange,
  onRemove,
  disabled = false,
  locate = true,
}: {
  label: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  onRemove?: () => void;
  disabled?: boolean;
  locate?: boolean;
}) {
  const { tr, rtl } = useLocale();
  const language = rtl ? "ar" : "en";
  const [typed, setTyped] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      latest.current += 1;
    },
    [],
  );

  const search = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const ask = ++latest.current;
    if (text.trim().length < MIN_CHARACTERS) {
      setSuggestions([]);
      return;
    }
    timer.current = setTimeout(() => {
      searchPlaces(text.trim(), language).then(
        (found) => {
          if (ask !== latest.current) return;
          setSuggestions(found);
          setMessage(found.length === 0 ? tr("No place found. Try another name.", "لم يتم العثور على مكان. جرّب اسماً آخر.") : "");
        },
        (error: unknown) => {
          if (ask !== latest.current) return;
          setSuggestions([]);
          setMessage(errorMessage(error, tr));
        },
      );
    }, DEBOUNCE_MS);
  };

  const type = (text: string) => {
    setTyped(text);
    setMessage("");
    if (value) onChange(null);
    search(text);
  };

  const choose = (place: Place) => {
    latest.current += 1;
    setTyped(null);
    setSuggestions([]);
    setMessage("");
    onChange(place);
  };

  const fillFromPhone = async () => {
    setMessage("");
    try {
      const place = await currentPlace(language);
      if ("refused" in place) {
        setMessage(
          place.refused === "permission"
            ? tr("Location permission was not given. Allow it in the phone settings, or search for the place.", "لم يتم منح إذن الموقع. اسمح به من إعدادات الهاتف أو ابحث عن المكان.")
            : tr("Your position is not available right now. Search for the place instead.", "موقعك غير متاح الآن. ابحث عن المكان بدلاً من ذلك."),
        );
        return;
      }
      choose(place);
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
  };

  return (
    <View style={styles.wrap}>
      <Field
        label={label}
        placeholder={tr("Search for a place", "ابحث عن مكان")}
        value={typed ?? value?.address ?? ""}
        onChangeText={type}
        editable={!disabled}
        maxLength={200}
      />
      {disabled || (!locate && !onRemove) ? null : (
        <View style={[styles.actions, rtl && { flexDirection: "row-reverse" }]}>
          {locate ? (
            <Pressable accessibilityRole="button" onPress={() => void fillFromPhone()} style={styles.action}>
              <AppIcon name="locate-outline" color={palette.teal} size={16} />
              <Txt size={12} weight="700" color={palette.teal}>{tr("Use my location", "استخدم موقعي")}</Txt>
            </Pressable>
          ) : null}
          {onRemove ? (
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Remove this stop", "إزالة هذه المحطة")} onPress={onRemove} style={styles.action}>
              <AppIcon name="close-circle-outline" color={palette.danger} size={16} />
              <Txt size={12} weight="700" color={palette.danger}>{tr("Remove", "إزالة")}</Txt>
            </Pressable>
          ) : null}
        </View>
      )}
      {suggestions.map((place, index) => (
        <Pressable key={`${place.lng},${place.lat},${index}`} accessibilityRole="button" onPress={() => choose(place)} style={styles.suggestion}>
          <AppIcon name="location-outline" color={palette.muted} size={16} />
          <Txt size={13} style={{ flex: 1 }}>{place.address}</Txt>
        </Pressable>
      ))}
      {message ? <Notice>{message}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  actions: { flexDirection: "row", gap: 16, paddingHorizontal: 4 },
  action: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32 },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 12,
    borderRadius: radius.medium,
    backgroundColor: palette.tealWash,
  },
});
