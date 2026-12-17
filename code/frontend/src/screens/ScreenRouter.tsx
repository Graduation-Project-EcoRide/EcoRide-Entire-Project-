import { WalletScreen } from "./shared/WalletScreen";
import { AlertsScreen } from "./shared/AlertsScreen";
import { HomeScreen } from "./passenger/HomeScreen";
import { RidesScreen } from "./passenger/RidesScreen";
import { RideDetailScreen } from "./passenger/RideDetailScreen";
import { BookingScreen } from "./passenger/BookingScreen";
import { SettingsScreen } from "./shared/SettingsScreen";
import { ProfileScreen } from "./shared/ProfileScreen";
import { SecurityScreen } from "./shared/SecurityScreen";
import { ChangePasswordScreen } from "./shared/ChangePasswordScreen";
import { ChangePhoneScreen } from "./shared/ChangePhoneScreen";
import { DeleteAccountScreen } from "./shared/DeleteAccountScreen";
import { SupportScreen } from "./shared/SupportScreen";
import { MapScreen } from "./shared/MapScreen";
import { DriverApplyScreen } from "./driver/DriverApplyScreen";
import { DriverHomeScreen } from "./driver/DriverHomeScreen";
import { DriverRideScreen } from "./driver/DriverRideScreen";
import { ActivityScreen } from "./shared/ActivityScreen";
import { SearchPickScreen } from "./passenger/SearchPickScreen";
import { ActiveRideScreen } from "./driver/ActiveRideScreen";
import { OfferRideScreen } from "./driver/OfferRideScreen";
import { RidePickScreen } from "./driver/RidePickScreen";
import { RideRouteScreen } from "./driver/RideRouteScreen";
import { EditRideScreen } from "./driver/EditRideScreen";
import { RequestsScreen } from "./driver/RequestsScreen";
import { ConversationScreen } from "./shared/ConversationScreen";
import { TicketScreen } from "./shared/TicketScreen";
import { ChatScreen } from "./shared/ChatScreen";
import { AuthScreen } from "./auth/AuthScreen";
import { useNavigation } from "../state/NavigationContext";

/** Shows the screen for the current navigation state. */
export function ScreenRouter() {
  const { screen } = useNavigation();
  switch (screen) {
    case "login":
    case "signup":
    case "otp":
    case "forgot":
      return <AuthScreen />;
    case "home":
      return <HomeScreen />;
    // the passenger's search steps: each picker gets its own key, so the map starts fresh for every step
    case "searchPickUp":
      return <SearchPickScreen key="pickup" which="pickup" />;
    case "searchDropOff":
      return <SearchPickScreen key="dropoff" which="dropoff" />;
    case "rides":
      return <RidesScreen />;
    case "rideDetail":
      return <RideDetailScreen />;
    case "booking":
      return <BookingScreen />;
    case "map":
      return <MapScreen />;
    case "wallet":
      return <WalletScreen />;
    case "alerts":
      return <AlertsScreen />;
    case "settings":
      return <SettingsScreen />;
    case "profile":
      return <ProfileScreen />;
    case "security":
      return <SecurityScreen />;
    case "changePassword":
      return <ChangePasswordScreen />;
    case "changePhone":
      return <ChangePhoneScreen />;
    case "deleteAccount":
      return <DeleteAccountScreen />;
    case "support":
      return <SupportScreen />;
    case "activity":
      return <ActivityScreen />;
    case "activeRide":
      return <ActiveRideScreen />;
    case "driverApply":
      return <DriverApplyScreen />;
    case "driverHome":
      return <DriverHomeScreen />;
    // the ride steps: each picker gets its own key, so the map starts fresh for every step
    case "ridePickStart":
      return <RidePickScreen key="start" which="start" />;
    case "ridePickEnd":
      return <RidePickScreen key="end" which="end" />;
    case "ridePickStop":
      return <RidePickScreen key="stop" which="stop" />;
    case "rideRoute":
      return <RideRouteScreen />;
    case "offerRide":
      return <OfferRideScreen />;
    case "editRide":
      return <EditRideScreen />;
    case "driverRide":
      return <DriverRideScreen />;
    case "requests":
      return <RequestsScreen />;
    case "chat":
      return <ChatScreen />;
    case "conversation":
      return <ConversationScreen />;
    case "ticket":
      return <TicketScreen />;
    default:
      return <HomeScreen />;
  }
}
