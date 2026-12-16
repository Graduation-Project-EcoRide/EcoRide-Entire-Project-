import { TripMap } from "../passenger/TripMap";

/**
 * The passenger's Map tab: the trip map. The driver has no Map tab (docs/DRIVER_UI_PLAN.md): the ride in progress is the
 * `activeRide` screen and a ride's route is on My ride.
 */
export function MapScreen() {
  return <TripMap />;
}
