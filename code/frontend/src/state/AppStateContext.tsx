import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { INITIAL_APP_STATE as INITIAL } from "./initialState";

type AppState = typeof INITIAL;

/** `setFullName`, `setPassword`, ...: one React state setter per value. */
type AppStateSetters = {
  [K in keyof AppState as `set${Capitalize<K>}`]: Dispatch<SetStateAction<AppState[K]>>;
};

type AppStateContextValue = AppState &
  AppStateSetters & {
    /** Logout: puts every value back to its starting value. */
    resetAppState: () => void;
  };

const AppStateContext = createContext<AppStateContextValue | null>(null);

/**
 * The parts of the app state that rarely change (the logout dialog and
 * the resets). The shell and navigation read only this, so typing in a field does not re-render them
 * (docs/REFACTORING_HISTORY.md). The setters are state setters or stable callbacks: their identity never changes.
 */
type AppControl = Pick<
  AppStateContextValue,
  | "showLogoutConfirm"
  | "setShowLogoutConfirm"
  | "setResetStage"
  | "setNewPassword"
  | "setConfirmPassword"
  | "resetAppState"
>;
const AppControlContext = createContext<AppControl | null>(null);

/**
 * App-level state: the typed values, kept above the screens so they are not lost when a screen
 * unmounts (checklist D5, E5, E13), and wiped only by logout (H5).
 *
 * This holds many unrelated values on purpose, as a first step; DI-25 tracks splitting it by
 * domain. Every change re-renders every consumer.
 */
export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(INITIAL.showLogoutConfirm);
  const [fullName, setFullName] = useState(INITIAL.fullName);
  const [password, setPassword] = useState(INITIAL.password);
  const [newPassword, setNewPassword] = useState(INITIAL.newPassword);
  const [confirmPassword, setConfirmPassword] = useState(INITIAL.confirmPassword);
  const [otp, setOtp] = useState(INITIAL.otp);
  const [otpPurpose, setOtpPurpose] = useState(INITIAL.otpPurpose);
  const [otpResendSeconds, setOtpResendSeconds] = useState(INITIAL.otpResendSeconds);
  const [resetStage, setResetStage] = useState(INITIAL.resetStage);
  const [rideSearch, setRideSearch] = useState(INITIAL.rideSearch);
  const [searchResult, setSearchResult] = useState(INITIAL.searchResult);
  const [selectedBookingId, setSelectedBookingId] = useState(INITIAL.selectedBookingId);
  const [selectedRide, setSelectedRide] = useState(INITIAL.selectedRide);
  const [paymentMethod, setPaymentMethod] = useState(INITIAL.paymentMethod);
  const [chatDrafts, setChatDrafts] = useState(INITIAL.chatDrafts);
  const [chatBookingId, setChatBookingId] = useState(INITIAL.chatBookingId);
  const [topUpAmount, setTopUpAmount] = useState(INITIAL.topUpAmount);
  const [topUpProofUri, setTopUpProofUri] = useState(INITIAL.topUpProofUri);
  const [cliqReference, setCliqReference] = useState(INITIAL.cliqReference);
  const [transferAt, setTransferAt] = useState(INITIAL.transferAt);
  const [withdrawAmount, setWithdrawAmount] = useState(INITIAL.withdrawAmount);
  const [payoutName, setPayoutName] = useState(INITIAL.payoutName);
  const [payoutAlias, setPayoutAlias] = useState(INITIAL.payoutAlias);
  const [supportCategory, setSupportCategory] = useState(INITIAL.supportCategory);
  const [supportDescription, setSupportDescription] = useState(INITIAL.supportDescription);
  const [supportEvidence, setSupportEvidence] = useState(INITIAL.supportEvidence);
  const [supportBookingId, setSupportBookingId] = useState(INITIAL.supportBookingId);
  const [supportRideId, setSupportRideId] = useState(INITIAL.supportRideId);
  const [selectedTicketId, setSelectedTicketId] = useState(INITIAL.selectedTicketId);
  const [nameDraft, setNameDraft] = useState(INITIAL.nameDraft);
  const [plateNumber, setPlateNumber] = useState(INITIAL.plateNumber);
  const [vehicleModel, setVehicleModel] = useState(INITIAL.vehicleModel);
  const [vehicleColor, setVehicleColor] = useState(INITIAL.vehicleColor);
  const [vehicleSeats, setVehicleSeats] = useState(INITIAL.vehicleSeats);
  const [drivingLicenceDoc, setDrivingLicenceDoc] = useState(INITIAL.drivingLicenceDoc);
  const [drivingLicenceExpiry, setDrivingLicenceExpiry] = useState(INITIAL.drivingLicenceExpiry);
  const [vehicleLicenceDoc, setVehicleLicenceDoc] = useState(INITIAL.vehicleLicenceDoc);
  const [vehicleLicenceExpiry, setVehicleLicenceExpiry] = useState(INITIAL.vehicleLicenceExpiry);
  const [insuranceDoc, setInsuranceDoc] = useState(INITIAL.insuranceDoc);
  const [vehicleType, setVehicleType] = useState(INITIAL.vehicleType);
  const [termsAccepted, setTermsAccepted] = useState(INITIAL.termsAccepted);
  const [rideDraft, setRideDraft] = useState(INITIAL.rideDraft);
  const [driverRideId, setDriverRideId] = useState(INITIAL.driverRideId);
  const [ridePlanFor, setRidePlanFor] = useState(INITIAL.ridePlanFor);
  const [rideEdit, setRideEdit] = useState(INITIAL.rideEdit);
  const [rideStopAt, setRideStopAt] = useState(INITIAL.rideStopAt);

  // Logout. The setters are stable, so this callback is created once. Every value is paired with
  // its setter in a typed map: TypeScript fails if a key is added to INITIAL_APP_STATE without a
  // setter here, so logout cannot silently drift from the starting values.
  const resetAppState = useCallback(() => {
    const setters: { [K in keyof AppState]: (value: AppState[K]) => void } = {
      showLogoutConfirm: setShowLogoutConfirm,
      fullName: setFullName,
      password: setPassword,
      newPassword: setNewPassword,
      confirmPassword: setConfirmPassword,
      otp: setOtp,
      otpPurpose: setOtpPurpose,
      otpResendSeconds: setOtpResendSeconds,
      resetStage: setResetStage,
      rideSearch: setRideSearch,
      searchResult: setSearchResult,
      selectedBookingId: setSelectedBookingId,
      selectedRide: setSelectedRide,
      paymentMethod: setPaymentMethod,
      chatDrafts: setChatDrafts,
      chatBookingId: setChatBookingId,
      topUpAmount: setTopUpAmount,
      topUpProofUri: setTopUpProofUri,
      cliqReference: setCliqReference,
      transferAt: setTransferAt,
      withdrawAmount: setWithdrawAmount,
      payoutName: setPayoutName,
      payoutAlias: setPayoutAlias,
      supportCategory: setSupportCategory,
      supportDescription: setSupportDescription,
      supportEvidence: setSupportEvidence,
      supportBookingId: setSupportBookingId,
      supportRideId: setSupportRideId,
      selectedTicketId: setSelectedTicketId,
      nameDraft: setNameDraft,
      plateNumber: setPlateNumber,
      vehicleModel: setVehicleModel,
      vehicleColor: setVehicleColor,
      vehicleSeats: setVehicleSeats,
      drivingLicenceDoc: setDrivingLicenceDoc,
      drivingLicenceExpiry: setDrivingLicenceExpiry,
      vehicleLicenceDoc: setVehicleLicenceDoc,
      vehicleLicenceExpiry: setVehicleLicenceExpiry,
      insuranceDoc: setInsuranceDoc,
      vehicleType: setVehicleType,
      termsAccepted: setTermsAccepted,
      rideDraft: setRideDraft,
      driverRideId: setDriverRideId,
      ridePlanFor: setRidePlanFor,
      rideEdit: setRideEdit,
      rideStopAt: setRideStopAt,
    };
    (Object.keys(INITIAL) as (keyof AppState)[]).forEach((key) => {
      (setters[key] as (value: unknown) => void)(INITIAL[key]);
    });
  }, []);

  // One value object over all the states; the lint rule cannot follow a memo this wide. The dependency list
  // below is kept in step with the object (the type is checked against initialState.ts).
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const value = useMemo<AppStateContextValue>(
    () => ({
      showLogoutConfirm, setShowLogoutConfirm,
      fullName, setFullName,
      password, setPassword,
      newPassword, setNewPassword,
      confirmPassword, setConfirmPassword,
      otp, setOtp,
      otpPurpose, setOtpPurpose,
      otpResendSeconds, setOtpResendSeconds,
      resetStage, setResetStage,
      rideSearch, setRideSearch,
      searchResult, setSearchResult,
      selectedBookingId, setSelectedBookingId,
      selectedRide, setSelectedRide,
      paymentMethod, setPaymentMethod,
      chatDrafts, setChatDrafts,
      chatBookingId, setChatBookingId,
      topUpAmount, setTopUpAmount,
      topUpProofUri, setTopUpProofUri,
      cliqReference, setCliqReference,
      transferAt, setTransferAt,
      withdrawAmount, setWithdrawAmount,
      payoutName, setPayoutName,
      payoutAlias, setPayoutAlias,
      supportCategory, setSupportCategory,
      supportDescription, setSupportDescription,
      supportEvidence, setSupportEvidence,
      supportBookingId, setSupportBookingId,
      supportRideId, setSupportRideId,
      selectedTicketId, setSelectedTicketId,
      nameDraft, setNameDraft,
      plateNumber, setPlateNumber,
      vehicleModel, setVehicleModel,
      vehicleColor, setVehicleColor,
      vehicleSeats, setVehicleSeats,
      drivingLicenceDoc, setDrivingLicenceDoc,
      drivingLicenceExpiry, setDrivingLicenceExpiry,
      vehicleLicenceDoc, setVehicleLicenceDoc,
      vehicleLicenceExpiry, setVehicleLicenceExpiry,
      insuranceDoc, setInsuranceDoc,
      vehicleType, setVehicleType,
      termsAccepted, setTermsAccepted,
      rideDraft, setRideDraft,
      driverRideId, setDriverRideId,
      ridePlanFor, setRidePlanFor,
      rideEdit, setRideEdit,
      rideStopAt, setRideStopAt,
      resetAppState,
    }),
    [
      showLogoutConfirm,
      fullName,
      password,
      newPassword,
      confirmPassword,
      otp,
      otpPurpose,
      otpResendSeconds,
      resetStage,
      rideSearch,
      searchResult,
      selectedBookingId,
      selectedRide,
      paymentMethod,
      chatDrafts,
      chatBookingId,
      topUpAmount,
      topUpProofUri,
      cliqReference,
      transferAt,
      withdrawAmount,
      payoutName,
      payoutAlias,
      supportCategory,
      supportDescription,
      supportEvidence,
      supportBookingId,
      supportRideId,
      selectedTicketId,
      nameDraft,
      plateNumber,
      vehicleModel,
      vehicleColor,
      vehicleSeats,
      drivingLicenceDoc,
      drivingLicenceExpiry,
      vehicleLicenceDoc,
      vehicleLicenceExpiry,
      insuranceDoc,
      vehicleType,
      termsAccepted,
      rideDraft,
      driverRideId,
      ridePlanFor,
      rideEdit,
      rideStopAt,
      resetAppState,
    ],
  );

  const control = useMemo<AppControl>(
    () => ({ showLogoutConfirm, setShowLogoutConfirm, setResetStage, setNewPassword, setConfirmPassword, resetAppState }),
    [showLogoutConfirm, resetAppState],
  );

  return (
    <AppControlContext.Provider value={control}>
      <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
    </AppControlContext.Provider>
  );
}

/** For the shell and navigation: re-renders only when the logout dialog or the Change-password return changes. */
export function useAppControl(): AppControl {
  const value = useContext(AppControlContext);
  if (!value) throw new Error("useAppControl must be used inside <AppStateProvider>");
  return value;
}

/** For screens: every value. Re-renders on any change, which is what a screen showing the values needs. */
export function useAppState(): AppStateContextValue {
  const value = useContext(AppStateContext);
  if (!value) throw new Error("useAppState must be used inside <AppStateProvider>");
  return value;
}
