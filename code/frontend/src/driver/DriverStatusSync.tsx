import { useSocketEvent } from "../realtime/useSocket";
import { useSession } from "../state/SessionContext";
import { DRIVER_EVENTS } from "./useDriverProfile";

/**
 * Keeps the signed-in user's account fresh when the driver's status changes (an approval, a rejection, a suspension),
 * so the Settings role switch and the driver notices follow it without a restart. Renders nothing.
 */
export function DriverStatusSync() {
  const { token, refreshMe } = useSession();
  useSocketEvent<{ type: string }>("notification", (event) => {
    if (token && DRIVER_EVENTS.test(event.type)) void refreshMe().catch(() => undefined);
  });
  return null;
}
