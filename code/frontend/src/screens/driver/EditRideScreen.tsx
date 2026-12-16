import { useState } from "react";
import { errorMessage } from "../../api/errors";
import { editRide } from "../../api/rides";
import { Button, Notice, PageScroll, Txt } from "../../components/primitives";
import { useDriverProfile } from "../../driver/useDriverProfile";
import { useLocale } from "../../i18n/LocaleContext";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";
import type { RideDraft } from "../../types";
import { validateRidePlan } from "../../validation";
import { RideForm } from "./RideForm";

/**
 * Step 4 of editing a ride (UC-22): the departure and the seats, then Save. Before any acceptance the driver came here through
 * the map steps (start, destination, route); after an acceptance only the seats can change, upwards, so the map steps are
 * skipped. Only what changed is sent; the backend tells the passengers.
 */
export function EditRideScreen() {
  const { tr } = useLocale();
  const { replaceWith } = useNavigation();
  const { rideEdit, setRideEdit, setRidePlanFor } = useAppState();
  const { profile } = useDriverProfile();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (!rideEdit) {
    return <PageScroll><Txt size={14} color={palette.muted}>{tr("There is no ride being edited.", "لا توجد رحلة قيد التعديل.")}</Txt></PageScroll>;
  }

  const { rideId, before, draft, onlySeats, minSeats } = rideEdit;
  const maxSeats = (profile?.vehicle.seatCapacity ?? 5) - 1;
  const setDraft = (next: RideDraft) => setRideEdit((current) => (current ? { ...current, draft: next } : current));

  const save = async () => {
    if (!draft.start || !draft.end || !draft.departureAt) return;
    const check = validateRidePlan({ ...draft, maxSeats, minSeats, now: onlySeats && before.departureAt ? before.departureAt.getTime() - 2 * 60 * 60 * 1000 : Date.now() });
    if (!check.ok) {
      setMessage(
        check.reason === "seats"
          ? tr(`Enter the seats for passengers: ${minSeats} to ${maxSeats}.`, `أدخل مقاعد الركاب: من ${minSeats} إلى ${maxSeats}.`)
          : check.reason === "window"
            ? tr("The departure must be between 90 minutes and 7 days from now.", "يجب أن تكون المغادرة بعد 90 دقيقة إلى 7 أيام من الآن.")
            : tr("Choose every place and the departure first.", "اختر كل الأماكن وموعد المغادرة أولاً."),
      );
      return;
    }
    const same = (a: { lng: number; lat: number } | null, b: { lng: number; lat: number } | null) => a?.lng === b?.lng && a?.lat === b?.lat;
    const changes: Parameters<typeof editRide>[1] = {};
    if (!same(draft.start, before.start)) changes.start = draft.start;
    if (!same(draft.end, before.end)) changes.end = draft.end;
    const stops = draft.stops.filter((stop) => stop !== null);
    if (stops.length !== before.stops.length || stops.some((stop, at) => !same(stop, before.stops[at] ?? null))) changes.stops = stops;
    if (draft.departureAt.getTime() !== before.departureAt?.getTime()) changes.departureAt = draft.departureAt;
    if (draft.seats !== before.seats) changes.seats = Number(draft.seats);
    if (Object.keys(changes).length === 0) {
      setMessage(tr("Nothing was changed.", "لم يتم تغيير أي شيء."));
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await editRide(rideId, changes);
      setRideEdit(null);
      setRidePlanFor("offer");
      replaceWith("driverRide", tr("The ride was updated. Passengers were told.", "تم تحديث الرحلة وإبلاغ الركاب."));
    } catch (error) {
      setMessage(errorMessage(error, tr));
      setBusy(false);
    }
  };

  return (
    <PageScroll>
      <RideForm draft={draft} onChange={setDraft} maxSeats={maxSeats} onlySeats={onlySeats} minSeats={minSeats} />
      {message ? <Notice>{message}</Notice> : null}
      <Button tone="teal" title={busy ? tr("Saving…", "جارٍ الحفظ…") : tr("Save changes", "حفظ التغييرات")} disabled={busy} onPress={() => void save()} />
    </PageScroll>
  );
}
