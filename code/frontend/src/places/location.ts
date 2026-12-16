import { useCallback, useEffect, useState } from "react";
import { Linking } from "react-native";
import * as Location from "expo-location";
import { addressAt, type Place } from "../api/geo";

/** The phone's own position as a place (UC-13 "use my location"): the foreground permission, the position, then its address. */

type PermissionState = "granted" | "denied" | "undetermined";

export async function locationPermission(): Promise<PermissionState> {
  const answer = await Location.getForegroundPermissionsAsync();
  return answer.granted ? "granted" : answer.canAskAgain ? "undetermined" : "denied";
}

/** Asks for the permission when it was not asked yet. */
export async function askLocationPermission(): Promise<PermissionState> {
  const answer = await Location.requestForegroundPermissionsAsync();
  return answer.granted ? "granted" : answer.canAskAgain ? "undetermined" : "denied";
}

/** The phone's position (asking for the permission first), or why there is none. Never throws. */
export async function devicePoint(): Promise<{ lng: number; lat: number } | { refused: "permission" | "position" }> {
  try {
    if ((await askLocationPermission()) !== "granted") return { refused: "permission" };
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lng: position.coords.longitude, lat: position.coords.latitude };
  } catch {
    return { refused: "position" };
  }
}

/** `{ refused: "permission" }` when the user said no, `{ refused: "position" }` when the phone has no position. */
export async function currentPlace(language: "en" | "ar"): Promise<Place | { refused: "permission" | "position" }> {
  const point = await devicePoint();
  if ("refused" in point) return point;
  return { address: await addressAt(point, language), ...point };
}

/**
 * The foreground location permission, for Settings → Location services: `state` is null until it is read. `act` asks
 * when the question was never asked, and otherwise opens the phone's own settings, where it can be changed.
 */
export function useLocationPermission() {
  const [state, setState] = useState<PermissionState | null>(null);

  useEffect(() => {
    let active = true;
    locationPermission().then(
      (answer) => {
        if (active) setState(answer);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  const act = useCallback(async () => {
    if (state === "undetermined") setState(await askLocationPermission());
    else await Linking.openSettings();
  }, [state]);

  return { state, act };
}

/**
 * The permissions a trip needs (FR16): the location while using the app, then "allow all the time" so the position keeps going to the
 * passengers when the phone is locked. `background` false means the driver must allow it in the phone's settings.
 */
export async function askTripPermission(): Promise<{ foreground: boolean; background: boolean }> {
  const foreground = (await Location.requestForegroundPermissionsAsync()).granted;
  if (!foreground) return { foreground, background: false };
  const background = await Location.requestBackgroundPermissionsAsync().then((answer) => answer.granted, () => false);
  return { foreground, background };
}
