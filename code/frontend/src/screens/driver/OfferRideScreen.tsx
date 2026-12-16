import { useState } from "react";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { createRide } from "../../api/rides";
import { Button, Notice, PageScroll, Txt } from "../../components/primitives";
import { useDriverProfile } from "../../driver/useDriverProfile";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { INITIAL_APP_STATE } from "../../state/initialState";
import { palette } from "../../theme";
import { validateRidePlan } from "../../validation";
import { useWallet } from "../../wallet/useWallet";
import { RideForm } from "./RideForm";

/**
 * Offering a ride (FR14, UC-12, UC-13), step 4: the departure and the seats after the route was chosen on the map (steps 1-3).
 * The draft is kept while the driver moves between screens. Before the form,
 * a wallet under the driver minimum or a vehicle change waiting for review explains why publishing is not possible; the
 * backend still decides and each of its refusals is shown in words.
 */
export function OfferRideScreen() {
  const { tr } = useLocale();
  const { go, replaceWith, showNotice } = useNavigation();
  const { rideDraft, setRideDraft } = useAppState();
  const { profile, loaded } = useDriverProfile();
  const { wallet } = useWallet();
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<ApiError | null>(null);

  if (!loaded || !profile) {
    return <PageScroll><Txt size={14} color={palette.muted}>{loaded ? tr("Only approved drivers can offer rides.", "يمكن للسائقين المعتمدين فقط عرض الرحلات.") : tr("Loading…", "جارٍ التحميل…")}</Txt></PageScroll>;
  }

  const maxSeats = profile.vehicle.seatCapacity - 1;
  const blocked = profile.pendingVehicle !== null || (wallet !== null && !wallet.canOfferRides);

  const publish = async () => {
    const check = validateRidePlan({ ...rideDraft, maxSeats, now: Date.now() });
    if (!check.ok) {
      showNotice(
        {
          start: tr("Choose the start location.", "اختر موقع الانطلاق."),
          stop: tr("Choose a place for every stop, or remove the empty one.", "اختر مكاناً لكل محطة أو احذف المحطة الفارغة."),
          end: tr("Choose the destination.", "اختر الوجهة."),
          departure: tr("Choose the departure date and time.", "اختر تاريخ المغادرة ووقتها."),
          window: tr("The departure must be between 90 minutes and 7 days from now.", "يجب أن تكون المغادرة بعد 90 دقيقة إلى 7 أيام من الآن."),
          seats: tr(`Enter the seats for passengers: 1 to ${maxSeats}.`, `أدخل مقاعد الركاب: من 1 إلى ${maxSeats}.`),
        }[check.reason],
      );
      return;
    }
    const { start, end, departureAt } = rideDraft;
    if (!start || !end || !departureAt) return;
    setSending(true);
    setRefusal(null);
    try {
      await createRide({ start, end, stops: rideDraft.stops.filter((stop) => stop !== null), departureAt, seats: Number(rideDraft.seats) });
      setRideDraft(INITIAL_APP_STATE.rideDraft);
      replaceWith("driverHome", tr("Your ride is published.", "تم نشر رحلتك."));
    } catch (error) {
      setRefusal(error instanceof ApiError ? error : new ApiError(0, "NETWORK_ERROR", null));
      setSending(false);
    }
  };

  return (
    <PageScroll>
      {profile.pendingVehicle ? (
        <Notice>{tr("A vehicle change is waiting for review. You cannot offer new rides until it is decided.", "تغيير المركبة بانتظار المراجعة. لا يمكنك عرض رحلات جديدة حتى يصدر القرار.")}</Notice>
      ) : null}
      {wallet && !wallet.canOfferRides ? (
        <>
          <Notice>{tr("Your available balance is below the driver minimum, so you cannot offer a ride yet. Top up your wallet first.", "رصيدك المتاح أقل من الحد الأدنى للسائق، لذلك لا يمكنك عرض رحلة بعد. اشحن محفظتك أولاً.")}</Notice>
          <Button title={tr("Charge account", "شحن المحفظة")} secondary tone="teal" onPress={() => go("wallet")} />
        </>
      ) : null}
      <RideForm draft={rideDraft} onChange={setRideDraft} maxSeats={maxSeats} />
      {refusal ? <Notice>{errorMessage(refusal, tr)}</Notice> : null}
      {refusal?.code === "BALANCE_BELOW_DRIVER_MINIMUM" ? <Button title={tr("Charge account", "شحن المحفظة")} secondary tone="teal" onPress={() => go("wallet")} /> : null}
      <Button tone="teal" title={sending ? tr("Publishing…", "جارٍ النشر…") : tr("Publish ride", "نشر الرحلة")} disabled={sending || blocked} onPress={() => void publish()} />
    </PageScroll>
  );
}
