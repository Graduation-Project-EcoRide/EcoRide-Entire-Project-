import { getWallet } from "../api/wallet";
import { useServerData } from "../realtime/useSocket";

/** Notification types after which the balances or the ledger may have changed (docs/socket-events.md). */
export const MONEY_EVENTS = /^(TOPUP_|WITHDRAWAL_|DEBT_RECOVERED|FARE_|DEPOSIT_|PASSENGER_REMOVED|RIDE_CANCELLED|RIDE_EXPIRED|BOOKING_DEFAULTED|NO_SHOW_REVERSED|DROPPED_OFF)/;

/**
 * The signed-in user's wallet (`GET /wallet`), kept true by `useServerData`: loaded when the screen opens, again when a money
 * notification arrives, after a reconnect, on return to the app and on `reload()` (pull to refresh, after a request).
 */
export function useWallet() {
  const { data, error, reload } = useServerData(getWallet, { notifications: MONEY_EVENTS });
  return { wallet: data, error, reload };
}
