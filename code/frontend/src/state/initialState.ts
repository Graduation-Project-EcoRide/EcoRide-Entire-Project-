import { OTP_RESEND_SECONDS } from "../constants";
import type { PaymentMethod, SearchItem } from "../api/bookings";
import type { SupportCategory } from "../api/support";
import type { ChosenDocument, OtpPurpose, ResetStage, RideDraft, RideEdit, RideSearchDraft, ScreenId, SearchResult, VehicleType } from "../types";

/**
 * Starting values of the navigation state (see NavigationContext). The navigation provider
 * uses these for its `useState` calls and for `resetNavigation()` on logout.
 */
export const INITIAL_NAVIGATION_STATE = {
  screen: "login" as ScreenId,
  history: [] as ScreenId[],
  notice: "",
};

/**
 * Starting values of the app-level state held by AppStateProvider. Both its `useState` calls
 * and `resetAppState()` (logout) use these, so logging out always returns to exactly the
 * values the app started with. (Language, the session fields, the navigation state and the OTP
 * timers have their own providers or hooks.)
 */

export const INITIAL_APP_STATE = {
  showLogoutConfirm: false,

  // sign-in, sign-up and password reset
  fullName: "",
  password: "",
  newPassword: "",
  confirmPassword: "",
  otp: "",
  otpPurpose: "signup" as OtpPurpose,
  // The wait before "Resend code", as the backend answered when it sent the code (resendAfterSec).
  otpResendSeconds: OTP_RESEND_SECONDS,
  resetStage: 0 as ResetStage,

  // passenger flow
  // the ride search (FR07), its answer, the ride and the booking the passenger opened, and the way to pay (FR09)
  rideSearch: { pickup: null, dropoff: null, date: null } as RideSearchDraft,
  searchResult: null as SearchResult | null,
  selectedRide: null as SearchItem | null,
  selectedBookingId: null as number | null,
  paymentMethod: "wallet" as PaymentMethod,

  // chat
  // a draft per conversation, and the booking whose conversation is open
  chatDrafts: {} as Record<number, string>,
  chatBookingId: null as number | null,

  // wallet, support, security, profile
  topUpAmount: "",
  // the CliQ top-up form (FR03) and the withdrawal form (UC-21)
  topUpProofUri: null as string | null,
  cliqReference: "",
  transferAt: null as Date | null,
  withdrawAmount: "",
  payoutName: "",
  payoutAlias: "",
  // a support request (UC-08): the backend's category, the text, the evidence file, the booking or ride it is about; the ticket opened
  supportCategory: "ride_dispute" as SupportCategory,
  supportDescription: "",
  supportEvidence: null as ChosenDocument | null,
  supportBookingId: null as number | null,
  supportRideId: null as number | null,
  selectedTicketId: null as number | null,
  // The name being edited on Personal information; null while it is not edited (the field then shows the account's name).
  nameDraft: null as string | null,

  // driver flow
  // the driver application (FR01, FR13): the vehicle, the three documents with the two expiry dates
  plateNumber: "",
  vehicleModel: "",
  vehicleColor: "",
  vehicleSeats: "",
  drivingLicenceDoc: null as ChosenDocument | null,
  drivingLicenceExpiry: null as Date | null,
  vehicleLicenceDoc: null as ChosenDocument | null,
  vehicleLicenceExpiry: null as Date | null,
  insuranceDoc: null as ChosenDocument | null,
  vehicleType: "Electric" as VehicleType,
  termsAccepted: false,
  // the ride being offered, and the ride the driver opened (FR14); kept while the user moves between screens
  rideDraft: { start: null, end: null, stops: [], departureAt: null, seats: "" } as RideDraft,
  driverRideId: null as number | null,
  // the step-by-step ride plan (pick start, destination, route, details): which draft the steps change, the ride being
  // edited (its draft lives here so it survives the step screens), and the stop the stop picker changes (null = a new stop)
  ridePlanFor: "offer" as "offer" | "edit",
  rideEdit: null as RideEdit | null,
  rideStopAt: null as number | null,
};
