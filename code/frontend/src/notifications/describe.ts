/**
 * What the app shows for a notification: its text (from the backend's own catalogue, in the language in use), an icon,
 * and the screen it opens. The text is generated (`generated/catalog.ts`, `npm run api:sync`); the icon and the screen are
 * the app's.
 */
import type { IconName, ScreenId } from "../types";
import { reasonText } from "../api/reasons";
import { NOTIFICATION_TEXTS, type NotificationParams } from "./generated/catalog";

type Tr = (en: string, ar: string) => string;

export type AppNotification = {
  id: number;
  type: string;
  params: NotificationParams;
  /** ISO time the server sent it. */
  at: string;
  read: boolean;
};

/** The text of a notification. `CHAT_MESSAGE` is the sender's own words and is shown as sent. A type this app version does not know still shows. */
export function notificationText(item: Pick<AppNotification, "type" | "params">, tr: Tr): string {
  const text = NOTIFICATION_TEXTS[item.type];
  if (!text) return tr("New notification", "إشعار جديد");
  const params = item.params.reason === undefined ? item.params : { ...item.params, reason: reasonText(item.params.reason, tr) };
  return text.single ? text.en(params) : tr(text.en(params), text.ar(params));
}

const groups: [prefixes: string[], icon: IconName][] = [
  [["TOPUP_", "WITHDRAWAL_", "DEBT_", "FARE_", "TOP_UP_", "CASH_", "DEPOSIT_", "DROPPED_OFF"], "wallet-outline"],
  [["DRIVER_", "RENEWAL_", "VEHICLE_", "REVERIFY_"], "document-text-outline"],
  [["CHAT_"], "chatbubble-outline"],
  [["TICKET_", "PAYMENT_", "NO_SHOW_"], "help-circle-outline"],
  [["ACCOUNT_"], "person-circle-outline"],
  [["MAINTENANCE"], "construct-outline"],
  [["BOOKING_", "RIDE_", "PASSENGER_", "DEPARTURE_", "END_RIDE", "MARKED_", "RATE_"], "car-outline"],
];

export function notificationIcon(type: string): IconName {
  return groups.find(([prefixes]) => prefixes.some((prefix) => type.startsWith(prefix)))?.[1] ?? "notifications-outline";
}

/** Where a notification leads: a screen, and the booking or the ride it is about. */
type NotificationTarget = { screen: ScreenId; bookingId?: number; rideId?: number };

/** The backend sends ids as numbers in a notification's params (the generated type says text): both are accepted. */
const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isInteger(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : undefined);

/**
 * The screen a notification opens, with the booking or ride in it (docs/INTEGRATION_ROADMAP.md). A passenger's booking
 * news opens the Booking; a driver's request news opens Passenger requests, a cancelled one opens My ride. Screens that do
 * not exist yet are completed in their phase; until then they open the user's home (null).
 */
export function notificationTarget(type: string, params: NotificationParams = {}, isDriver = false): NotificationTarget | null {
  const bookingId = numberOf(params.bookingId);
  const rideId = numberOf(params.rideId);
  // after the trip: a payment or a rating opens the booking (passenger) or My ride (driver)
  if (/^(TOP_UP_TO_PAY|CASH_DUE|CASH_CONFIRM_REQUEST|FARE_PAID|RATE_TRIP|PAYMENT_DISPUTED|BOOKING_DEFAULTED|FARE_REFUNDED|NO_SHOW_REVERSED|MARKED_NO_SHOW|DROPPED_OFF)/.test(type)) {
    if (isDriver || type === "CASH_CONFIRM_REQUEST") return rideId ? { screen: "driverRide", rideId } : null;
    return bookingId ? { screen: "booking", bookingId } : null;
  }
  if (/^(TOPUP_|WITHDRAWAL_|DEBT_|TOP_UP_)/.test(type)) return { screen: "wallet" };
  if (/^(DRIVER_|RENEWAL_|VEHICLE_CHANGE_|REVERIFY_|DRIVER_ROLE_)/.test(type)) return { screen: "driverApply" };
  if (type === "CHAT_MESSAGE") return bookingId ? { screen: "conversation", bookingId } : { screen: "chat" };
  if (/^TICKET_/.test(type)) return { screen: "support" };
  // the trip: the passenger's live map (the Map tab); the driver's My ride, which starts or opens the active ride
  if (/^(DEPARTURE_SOON|DEPARTURE_NOW|END_RIDE_PROMPT|RIDE_STARTED|DRIVER_ARRIVED)/.test(type)) {
    if (!isDriver) return { screen: "map" };
    return rideId ? { screen: "driverRide", rideId } : null;
  }
  // the driver's side
  if (type === "BOOKING_REQUEST_RECEIVED") return { screen: "requests" };
  if (type === "BOOKING_CANCELLED_BY_PASSENGER" || type === "BOOKING_CANCELLED_BY_SYSTEM") return rideId ? { screen: "driverRide", rideId } : { screen: "requests" };
  // the passenger's side
  if (bookingId && /^(BOOKING_|RIDE_UPDATED|RIDE_CANCELLED|RIDE_EXPIRED|PASSENGER_REMOVED)/.test(type)) return { screen: "booking", bookingId };
  return null;
}
