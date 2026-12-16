/**
 * The driver's GPS during a ride in progress (FR16, UC-26, NFR02): a fix every 5 seconds goes to the server as `location:update`, whose
 * answer carries the distance driven so far. With "allow all the time" and a build that can run it, a background location task keeps
 * sending while the app is in the background; Expo Go cannot run that task on Android, so there the fixes come from a foreground watch
 * while the app is open (DI-34: a development build lifts that). Plain module state: it outlives the screens and is read with `useTracker`.
 */
import { useSyncExternalStore } from "react";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { sendLocation } from "../realtime/socket";

const TASK = "ecoride-trip-location";
const INTERVAL_MS = 5000;

type Fix = { lng: number; lat: number; accuracy?: number; at: string };
type Tracker = { rideId: number | null; km: number | null; lastFix: Fix | null; mode: "background" | "foreground" | null };

let state: Tracker = { rideId: null, km: null, lastFix: null, mode: null };
let watch: Location.LocationSubscription | null = null;
const listeners = new Set<() => void>();
const set = (changes: Partial<Tracker>) => {
  state = { ...state, ...changes };
  listeners.forEach((notify) => notify());
};

async function report(location: Location.LocationObject) {
  const rideId = state.rideId;
  if (rideId === null) return;
  const fix: Fix = { lng: location.coords.longitude, lat: location.coords.latitude, at: new Date(location.timestamp || Date.now()).toISOString() };
  if (location.coords.accuracy != null) fix.accuracy = location.coords.accuracy;
  set({ lastFix: fix });
  // THROTTLED, LOW_ACCURACY and IMPLAUSIBLE_JUMP are ignored quietly; a fix while offline is simply lost (the server counts a GPS gap)
  const ack = await sendLocation({ rideId, lng: fix.lng, lat: fix.lat, ...(fix.accuracy !== undefined ? { accuracy: Math.round(fix.accuracy) } : {}) });
  if (ack.ok && typeof ack.km === "number" && state.rideId === rideId) set({ km: ack.km });
}

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error) return;
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations ?? [];
  const latest = locations[locations.length - 1];
  if (latest) await report(latest);
});

/** Starts sending fixes for `rideId` (once; calling it again for the same ride does nothing). */
export async function startTracking(rideId: number, backgroundAllowed: boolean): Promise<void> {
  if (state.rideId === rideId && state.mode !== null) return;
  await stopTracking();
  set({ rideId, km: null, lastFix: null });
  if (backgroundAllowed) {
    try {
      await Location.startLocationUpdatesAsync(TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: INTERVAL_MS,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        foregroundService: { notificationTitle: "EcoRide trip", notificationBody: "Sharing your location with your passengers" },
      });
      set({ mode: "background" });
      return;
    } catch {
      // Expo Go on Android cannot run a background location task: the foreground watch below takes over
    }
  }
  watch = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: INTERVAL_MS, distanceInterval: 0 }, (location) => void report(location));
  set({ mode: "foreground" });
}

/** Stops sending (the ride ended or was cancelled, or the user signed out). */
export async function stopTracking(): Promise<void> {
  watch?.remove();
  watch = null;
  if (state.mode === "background") await Location.stopLocationUpdatesAsync(TASK).catch(() => undefined);
  set({ rideId: null, km: null, lastFix: null, mode: null });
}

export function useTracker(): Tracker {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    () => state,
  );
}
