import { getDriverProfile, type DriverProfile } from "../api/driver";
import { useServerData } from "../realtime/useSocket";

/**
 * The driver profile (`GET /driver/profile`), kept true by `useServerData`: `loaded` turns true once the server answered,
 * `profile` is null when the user never applied. Reloaded when a driver notification arrives, after a reconnect and on
 * return to the app; `setProfile` takes the answer of a submission.
 */
export function useDriverProfile() {
  const { data, error, loading, reload, setData } = useServerData(getDriverProfile, { notifications: DRIVER_EVENTS });
  return { loaded: !loading || data !== null, profile: data as DriverProfile | null, error, reload, setProfile: setData };
}

/** Notification types after which the driver's status may have changed (docs/socket-events.md): the application, a renewal, a vehicle change, a suspension. */
export const DRIVER_EVENTS = /^(DRIVER_|RENEWAL_|VEHICLE_CHANGE_)/;
