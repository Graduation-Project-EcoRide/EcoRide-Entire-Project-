import { TripMap } from "../passenger/TripMap";

/**
 * The passenger's trip map, a stack screen (`map`, "Your trip") opened from Home, Booking and the trip notifications. Neither
 * role has a Map tab any more (docs/Archive/PASSENGER_UI_PLAN.md): the driver's ride in progress is the `activeRide` screen.
 */
export function MapScreen() {
  return <TripMap />;
}
