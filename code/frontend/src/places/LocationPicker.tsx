import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import MapView, { Marker, UrlTile, type Region } from "react-native-maps";
import { ApiError } from "../api/client";
import { errorMessage } from "../api/errors";
import { addressAt, type Place } from "../api/geo";
import { tilesUrl } from "../components/mapTiles";
import { Button, Txt } from "../components/primitives";
import { AppIcon } from "../components/shared";
import { useLocale } from "../i18n/LocaleContext";
import { useAccent } from "../state/SessionContext";
import { palette, radius } from "../theme";
import { devicePoint } from "./location";
import { PlaceField } from "./PlaceField";

type Point = { lng: number; lat: number };

/** Central Amman: where the map opens when there is no starting point and the phone's position is not available. */
const AMMAN: Point = { lng: 35.9106, lat: 31.9539 };
/** About a city district across: close enough to see the streets. */
const DELTA = { latitudeDelta: 0.012, longitudeDelta: 0.012 };
const DEBOUNCE_MS = 400;
const PIN_SIZE = 46;

const regionOf = (point: Point, delta = DELTA): Region => ({ latitude: point.lat, longitude: point.lng, ...delta });
/** Two centers closer than about 5 m are the same place (the map rounds the center it reports). */
const samePoint = (a: Point, b: Point) => Math.abs(a.lng - b.lng) < 0.00005 && Math.abs(a.lat - b.lat) < 0.00005;

type Address =
  | { state: "moving" }
  | { state: "loading" }
  | { state: "ready"; place: Place }
  | { state: "failed"; message: string };

/**
 * A place chosen on a full-screen map (UC-13), the center-pin pattern of ride-hailing apps. The pin is fixed at the center
 * and the map moves under it. When the map stops (400 ms later) the address of the center is asked; only the latest answer
 * counts. Tapping the map moves it to that point; the search bar and the "My location" button move it too. Confirm is enabled
 * only when the center has an address. Generic, in the role's colour: the driver's ride steps and the passenger's ride search use it.
 *
 * `initialPoint` with an `address` opens on that place, ready to confirm (a place chosen before). Without it the map asks for
 * the phone's position and falls back to central Amman; it never waits for the answer. `otherMarkers` are pins that stay on the
 * map (the start while the destination is chosen).
 */
export function LocationPicker({
  title,
  initialPoint,
  otherMarkers = [],
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  initialPoint?: Point & { address?: string };
  otherMarkers?: { point: Point; title: string; color: string }[];
  confirmLabel: string;
  onConfirm: (place: Place) => void;
  onCancel: () => void;
}) {
  const { tr, rtl } = useLocale();
  // the role's colour: green for the passenger, teal for the driver
  const accent = useAccent();
  const language = rtl ? "ar" : "en";
  const map = useRef<MapView>(null);
  const [start] = useState<Point>(() => initialPoint ?? AMMAN);
  const center = useRef<Point>(start);
  const delta = useRef(DELTA);
  // the place whose name is already known (the starting place, a search result): its center needs no reverse geocoding
  const [startPlace] = useState<Place | null>(() => (initialPoint?.address ? { address: initialPoint.address, lng: initialPoint.lng, lat: initialPoint.lat } : null));
  const known = useRef<Place | null>(startPlace);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(false);
  const [address, setAddress] = useState<Address>(() => (startPlace ? { state: "ready", place: startPlace } : { state: "loading" }));
  const [notice, setNotice] = useState("");

  // the address of a center: the known name, or the backend's reverse geocoding (only the latest request may answer)
  const settle = (point: Point) => {
    center.current = point;
    if (timer.current) clearTimeout(timer.current);
    const ask = ++latest.current;
    if (known.current && samePoint(known.current, point)) {
      setAddress({ state: "ready", place: known.current });
      return;
    }
    known.current = null;
    setAddress({ state: "loading" });
    lookUp(point, ask);
  };

  // the reverse geocoding of a center, 400 ms later; only the request numbered `ask` may still answer
  const lookUp = (point: Point, ask: number) => {
    timer.current = setTimeout(() => {
      addressAt(point, language).then(
        (found) => {
          if (ask === latest.current) setAddress({ state: "ready", place: { address: found, lng: point.lng, lat: point.lat } });
        },
        (error: unknown) => {
          if (ask !== latest.current) return;
          setAddress({
            state: "failed",
            message:
              error instanceof ApiError && error.code === "NOT_FOUND"
                ? tr("There is no address here. Move the map to a street.", "لا يوجد عنوان هنا. حرّك الخريطة إلى شارع.")
                : errorMessage(error, tr),
          });
        },
      );
    }, DEBOUNCE_MS);
  };

  const moveTo = (point: Point, name?: string) => {
    touched.current = true;
    if (name) known.current = { address: name, lng: point.lng, lat: point.lat };
    map.current?.animateToRegion(regionOf(point, delta.current), 350);
    // the map reports the end of the move too; settling here as well keeps the card right if it does not
    settle(point);
  };

  // the phone's position: on opening (quiet, it never overrides a place the user moved to) or from the "My location" button
  const onDevice = (point: Awaited<ReturnType<typeof devicePoint>>, quiet: boolean) => {
    setNotice("");
    if ("refused" in point) {
      if (!quiet) {
        setNotice(
          point.refused === "permission"
            ? tr("Location permission was not given. Allow it in the phone settings, or search for the place.", "لم يتم منح إذن الموقع. اسمح به من إعدادات الهاتف أو ابحث عن المكان.")
            : tr("Your position is not available right now. Search for the place instead.", "موقعك غير متاح الآن. ابحث عن المكان بدلاً من ذلك."),
        );
      }
      return;
    }
    // on opening, the phone's answer must not pull the map away from a place the user already moved to
    if (quiet && touched.current) return;
    moveTo(point);
  };

  useEffect(() => {
    // the card already shows the starting place's name, or "loading": only the lookup is started here
    if (!startPlace) lookUp(start, ++latest.current);
    if (!initialPoint) void devicePoint().then((point) => onDevice(point, true));
    return () => {
      if (timer.current) clearTimeout(timer.current);
      latest.current += 1;
    };
    // once, when the picker opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moving = address.state === "moving";
  const ready = address.state === "ready" ? address.place : null;

  return (
    <View style={styles.screen}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        mapType="none"
        initialRegion={regionOf(start)}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        accessibilityLabel={tr("Map", "الخريطة")}
        onRegionChange={() => {
          if (address.state !== "moving") setAddress({ state: "moving" });
        }}
        onPanDrag={() => {
          touched.current = true;
        }}
        onRegionChangeComplete={(region, details) => {
          // the map also reports its first load and the end of our own animations: only a gesture counts as the user moving it
          if (details?.isGesture) touched.current = true;
          delta.current = { latitudeDelta: region.latitudeDelta, longitudeDelta: region.longitudeDelta };
          settle({ lng: region.longitude, lat: region.latitude });
        }}
        onPress={(event) => moveTo({ lng: event.nativeEvent.coordinate.longitude, lat: event.nativeEvent.coordinate.latitude })}
      >
        <UrlTile urlTemplate={tilesUrl()} maximumZ={19} flipY={false} />
        {otherMarkers.map((marker, index) => (
          <Marker key={`${marker.point.lng},${marker.point.lat},${index}`} coordinate={{ latitude: marker.point.lat, longitude: marker.point.lng }} pinColor={marker.color} title={marker.title} />
        ))}
      </MapView>

      {/* the center pin: its tip is the exact center of the map; it lifts while the map moves */}
      <View style={styles.pinLayer} pointerEvents="none">
        <View style={{ transform: [{ translateY: -PIN_SIZE / 2 - (moving ? 10 : 0) }] }} accessibilityLabel={tr("Chosen point", "النقطة المختارة")}>
          <AppIcon name="location" color={accent.main} size={PIN_SIZE} />
        </View>
        <View style={[styles.pinShadow, moving && { opacity: 0.35 }]} />
      </View>

      <View style={styles.search}>
        <PlaceField label={tr("Search for a place", "ابحث عن مكان")} value={null} onChange={(place) => place && moveTo(place, place.address)} locate={false} />
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={tr("My location", "موقعي")} onPress={() => void devicePoint().then((point) => onDevice(point, false))} style={[styles.locate, rtl ? { left: 16 } : { right: 16 }]}>
        <AppIcon name="locate" color={accent.main} size={24} />
      </Pressable>

      <View style={styles.card}>
        <Txt size={13} weight="700" color={palette.muted}>{title}</Txt>
        <View style={[styles.addressRow, rtl && { flexDirection: "row-reverse" }]}>
          {address.state === "loading" ? <ActivityIndicator color={accent.main} /> : <AppIcon name="location-outline" color={accent.main} size={20} />}
          <Txt size={15} weight="700" style={{ flex: 1 }}>
            {ready ? ready.address : address.state === "failed" ? "—" : "…"}
          </Txt>
        </View>
        {address.state === "failed" ? <Txt size={13} color={palette.danger}>{address.message}</Txt> : null}
        {notice ? <Txt size={13} color={palette.danger}>{notice}</Txt> : null}
        <Button tone={accent.tone} title={confirmLabel} disabled={!ready || moving} onPress={() => ready && onConfirm(ready)} />
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
          <Txt size={13} weight="700" color={accent.main}>{tr("Cancel", "إلغاء")}</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.mapLand },
  pinLayer: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  pinShadow: { position: "absolute", width: 10, height: 4, borderRadius: 5, backgroundColor: palette.black, opacity: 0.2 },
  search: { position: "absolute", top: 12, left: 12, right: 12, padding: 10, borderRadius: radius.card, backgroundColor: palette.white },
  locate: {
    position: "absolute",
    bottom: 230,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.white,
    elevation: 4,
  },
  card: { position: "absolute", left: 0, right: 0, bottom: 0, gap: 10, padding: 18, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, backgroundColor: palette.white, elevation: 8 },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 },
  cancel: { alignSelf: "center", paddingVertical: 4, minHeight: 32, justifyContent: "center" },
});
