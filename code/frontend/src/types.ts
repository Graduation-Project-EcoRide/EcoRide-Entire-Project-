import type { ComponentProps } from "react";
import type { SearchItem } from "./api/bookings";
import type { Place } from "./api/geo";
import type Ionicons from "@expo/vector-icons/Ionicons";

export type ScreenId =
  | "login"
  | "signup"
  | "otp"
  | "forgot"
  | "home"
  | "rides"
  | "rideDetail"
  | "booking"
  | "map"
  | "wallet"
  | "alerts"
  | "settings"
  | "profile"
  | "security"
  | "changePassword"
  | "changePhone"
  | "deleteAccount"
  | "support"
  | "activity"
  | "activeRide"
  | "driverApply"
  | "driverHome"
  | "searchPickUp"
  | "searchDropOff"
  | "ridePickStart"
  | "ridePickEnd"
  | "ridePickStop"
  | "rideRoute"
  | "offerRide"
  | "editRide"
  | "driverRide"
  | "requests"
  | "chat"
  | "conversation"
  | "ticket";

export type IconName = ComponentProps<typeof Ionicons>["name"];

/** Screens the bottom tab bar can open. */
export type TabTarget = "home" | "settings" | "driverHome" | "requests" | "chat" | "activity";

/** Why the OTP screen was opened: finishing sign-up, resetting a forgotten password, or unlocking sign-in. */
export type OtpPurpose = "signup" | "forgot" | "unlock";

/** 0 = enter the phone number, 2 = choose a new password (the middle step is the OTP screen). */
export type ResetStage = 0 | 2;

/** A document the user chose for an upload: its file:// address on the phone and its name (shown to the user). */
export type ChosenDocument = { uri: string; name: string };

/** The ride being offered (FR14): the places chosen on the map search, the departure and the seats. A stop is null until a place is chosen for it. */
export type RideDraft = {
  start: Place | null;
  end: Place | null;
  stops: (Place | null)[];
  departureAt: Date | null;
  seats: string;
};

/** A ride being edited (UC-22): its id, the values before the edit, the draft, and whether only the seats may change (upwards). */
export type RideEdit = {
  rideId: number;
  before: RideDraft;
  draft: RideDraft;
  onlySeats: boolean;
  minSeats: number;
  vehicleType: "electric" | "hybrid";
};

export type VehicleType = "Electric" | "Hybrid";

/** What a ride search found (`GET /rides/search`): the rides of the day and, when there are none, later ones on the same route. */
export type SearchResult = { rides: SearchItem[]; alternativeTimes: SearchItem[]; nearby: SearchItem[]; pickup: Place; dropoff: Place };

/** The places and the day of a ride search (FR07). `date` null means today. */
export type RideSearchDraft = { pickup: Place | null; dropoff: Place | null; date: Date | null };
