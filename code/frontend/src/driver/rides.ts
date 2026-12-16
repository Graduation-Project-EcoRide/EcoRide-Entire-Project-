/** The driver's upcoming rides (Driver home, the Map tab) and the ride status texts. */
import { listUpcomingRides, type RideSummary } from "../api/rides";
import { useServerData } from "../realtime/useSocket";

/**
 * The driver's upcoming rides (`GET /rides/mine`), kept true by `useServerData`: loaded when the screen opens, and again when a
 * ride or a booking of the driver changes (`ride:updated`, `booking:updated`), after a reconnect and on return to the app.
 * `rides` is null until the first answer.
 */
export function useUpcomingRides() {
  const { data, error, reload } = useServerData(listUpcomingRides, { events: ["ride:updated", "booking:updated"] });
  return { rides: data, error, reload };
}

type Tr = (en: string, ar: string) => string;
type Status = NonNullable<RideSummary["status"]>;

const LABELS: Record<Status, readonly [string, string]> = {
  available: ["Available", "متاحة"],
  full: ["Full", "ممتلئة"],
  in_progress: ["In progress", "جارية"],
  completed: ["Completed", "مكتملة"],
  cancelled: ["Cancelled", "ملغاة"],
  expired: ["Expired", "منتهية"],
};

export const rideStatusLabel = (status: Status, tr: Tr): string => tr(LABELS[status][0], LABELS[status][1]);
