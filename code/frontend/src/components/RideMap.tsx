import { useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, UrlTile } from "react-native-maps";
import { formatTime } from "../api/format";
import { useLocale } from "../i18n/LocaleContext";
import { palette, radius } from "../theme";
import { JORDAN, tilesUrl } from "./mapTiles";
import { Txt } from "./primitives";

type Point = { lng: number; lat: number };

/** Shared so a map without a route keeps the same (memoized) empty line on every render. */
const NO_ROUTE: number[][] = [];

const toCoordinate = (point: Point) => ({ latitude: point.lat, longitude: point.lng });

/** The backend's road geometry (`[lng, lat]` pairs) as map coordinates, every point kept. */
const toLatLngs = (route: readonly (readonly number[])[]) =>
  route.flatMap(([lng, lat]) => (lng === undefined || lat === undefined ? [] : [{ latitude: lat, longitude: lng }]));

/**
 * The map (D6): OpenStreetMap tiles with their credit, the route line (`[lng, lat]` pairs from the backend), a marker for the
 * start, each stop and the end, and an optional live marker with the time it was last updated (the trip, Phase 9). It fits
 * itself to what it draws.
 */
export function RideMap({
  start,
  end,
  stops = [],
  route = NO_ROUTE,
  live,
  height = 240,
  interactive = false,
}: {
  start?: Point | null;
  end?: Point | null;
  stops?: Point[];
  route?: [number, number][] | number[][];
  /** The driver's live position; `stale` (no fix for more than 15 seconds, FR11) shows when it was last updated. */
  live?: { lng: number; lat: number; at: string; stale?: boolean } | null;
  /** Pixels, or "fill" to take all the space its parent gives it (the full-screen route review). */
  height?: number | "fill";
  /** The user can pan and zoom. Off by default: a map inside a scrolling page would swallow the swipe that scrolls the page. */
  interactive?: boolean;
}) {
  const { tr, rtl } = useLocale();
  const map = useRef<MapView>(null);
  const shown = [start, ...stops, end, live].filter((point): point is Point => Boolean(point));
  const line = useMemo(() => toLatLngs(route), [route]);
  const fit = () => {
    const points = line.length > 1 ? line : shown.map(toCoordinate);
    if (points.length > 0) map.current?.fitToCoordinates(points, { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false });
  };

  return (
    <View style={[styles.frame, height === "fill" ? styles.fill : { height }]}>
      <MapView
        ref={map}
        style={styles.map}
        mapType="none"
        initialRegion={JORDAN}
        onMapReady={fit}
        onLayout={fit}
        rotateEnabled={false}
        pitchEnabled={false}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        toolbarEnabled={false}
        accessibilityLabel={tr("Map", "الخريطة")}
      >
        <UrlTile urlTemplate={tilesUrl()} maximumZ={19} flipY={false} />
        {line.length > 1 ? <Polyline coordinates={line} strokeColor={palette.green} strokeWidth={5} /> : null}
        {start ? <Marker coordinate={toCoordinate(start)} pinColor="green" title={tr("Start", "الانطلاق")} /> : null}
        {stops.map((stop, index) => <Marker key={`${stop.lng},${stop.lat},${index}`} coordinate={toCoordinate(stop)} pinColor="orange" title={tr(`Stop ${index + 1}`, `المحطة ${index + 1}`)} />)}
        {end ? <Marker coordinate={toCoordinate(end)} pinColor="teal" title={tr("Destination", "الوجهة")} /> : null}
        {live ? <Marker coordinate={toCoordinate(live)} pinColor="blue" title={tr("Live position", "الموقع المباشر")} /> : null}
      </MapView>
      <View style={[styles.credit, rtl ? { left: 6 } : { right: 6 }]} pointerEvents="none">
        <Txt size={10} color={palette.muted}>© OpenStreetMap contributors</Txt>
      </View>
      {live?.stale ? (
        <View style={[styles.updated, rtl ? { right: 8 } : { left: 8 }]} pointerEvents="none">
          <Txt size={11} weight="700" color={palette.teal}>{tr("Last updated", "آخر تحديث")} {formatTime(live.at, rtl, true)}</Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.card, overflow: "hidden", backgroundColor: palette.mapLand },
  map: { flex: 1 },
  fill: { flex: 1, borderRadius: 0 },
  credit: { position: "absolute", bottom: 4, backgroundColor: palette.mapCredit, paddingHorizontal: 5, borderRadius: 4 },
  updated: { position: "absolute", top: 8, backgroundColor: palette.white, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 },
});
