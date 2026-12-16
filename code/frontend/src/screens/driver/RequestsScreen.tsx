import { useState } from "react";
import { View } from "react-native";
import type { Booking } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../../api/format";
import { listUpcomingRides, type RideSummary } from "../../api/rides";
import { acceptBooking, listRideRequests, rejectBooking, type RejectReason } from "../../api/requests";
import { PersonLine, useTimeLeft } from "../../bookings";
import { Button, Card, Chip, Notice, PageScroll, RouteLine, Txt } from "../../components/primitives";
import { AppIcon, ChoiceChips } from "../../components/shared";
import { shared } from "../../components/sharedStyles";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { palette } from "../../theme";

type RideRequests = { ride: RideSummary; requests: Booking[] };

/** Every upcoming ride of the driver with its pending requests, rides in departure order and requests oldest first (UC-14). */
async function loadRequests(): Promise<RideRequests[]> {
  const rides = await listUpcomingRides();
  const all = await Promise.all(rides.map(async (ride) => ({ ride, requests: ride.id === undefined ? [] : await listRideRequests(ride.id) })));
  return all.filter((entry) => entry.requests.length > 0);
}

/** The time left to answer a request, as a chip ("12 h 0 min left"), or "Pending" once the time is shown elsewhere. */
export function RequestChip({ expiresAt }: { expiresAt: string | null | undefined }) {
  const { tr } = useLocale();
  const left = useTimeLeft(expiresAt);
  return <Chip label={left ? tr(`${left} left`, `متبقي ${left}`) : tr("Pending", "قيد الانتظار")} tone="amber" />;
}

/**
 * Accept or Reject one pending request (FR15, UC-14). Reject asks for a reason first. `onAnswered(accepted)` runs after the server
 * answered; `onFailed` gets a refusal (the caller shows it and refreshes when the request is gone).
 */
export function RequestActions({ request, onAnswered, onFailed }: { request: Booking; onAnswered: (accepted: boolean) => void; onFailed: (error: unknown) => void }) {
  const { tr, rtl } = useLocale();
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (accepted: boolean, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      onAnswered(accepted);
    } catch (error) {
      onFailed(error);
    }
    setBusy(false);
  };

  const reasons = ([
    ["PICKUP_TOO_FAR", "Pick-up too far", "الانطلاق بعيد"],
    ["ROUTE_MISMATCH", "Route does not match", "المسار لا يطابق"],
    ["SCHEDULE_CHANGE", "Schedule change", "تغيّر الجدول"],
    ["OTHER", "Other", "سبب آخر"],
  ] as const).map(([value, en, ar]) => ({ value: value as RejectReason | "", label: tr(en, ar) }));

  return rejecting ? (
    <View style={{ gap: 10 }}>
      <Txt size={13} weight="700">{tr("Why are you declining?", "ما سبب الرفض؟")}</Txt>
      <ChoiceChips options={reasons} value="" onSelect={(reason) => reason && void run(false, () => rejectBooking(request.id, reason))} variant="chip" />
      <Button title={tr("Back", "رجوع")} compact secondary onPress={() => setRejecting(false)} disabled={busy} />
    </View>
  ) : (
    <View style={[shared.buttonRow, rtl && { flexDirection: "row-reverse" }]}>
      <Button title={tr("Accept", "قبول")} compact onPress={() => void run(true, () => acceptBooking(request.id))} disabled={busy} />
      <Button title={tr("Reject", "رفض")} compact secondary onPress={() => setRejecting(true)} disabled={busy} />
    </View>
  );
}

/** The pending requests, with their live reload (Passenger requests and the Requests section of the driver's Messages). */
export function usePendingRequests() {
  return useServerData(loadRequests, { events: ["booking:updated", "ride:updated"], notifications: /^BOOKING_/ });
}

/**
 * The requests as the same cards as the accepted passengers: the person, the points and the departure. A card opens the chat with
 * this passenger (the conversation screen), with the details and Accept / Reject on top (F54: a request can chat before the answer).
 * `requests` is `usePendingRequests()` of the screen that shows it.
 */
export function RequestsList({ requests: { data, error } }: { requests: ReturnType<typeof usePendingRequests> }) {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { setChatBookingId } = useAppState();
  const all = (data ?? []).flatMap(({ ride, requests }) => requests.map((request) => ({ request, ride })));

  return (
    <>
      {error && data === null ? <Notice>{errorMessage(error, tr)}</Notice> : null}
      {data?.length === 0 ? <Txt size={14} color={palette.muted}>{tr("No requests are waiting for you.", "لا توجد طلبات بانتظارك.")}</Txt> : null}
      {all.map(({ request, ride }) => (
        <Card key={request.id} onPress={() => { setChatBookingId(request.id); go("conversation"); }}>
          <PersonLine
            person={request.passenger}
            trailing={
              <View style={{ flexDirection: rtl ? "row-reverse" : "row", alignItems: "center", gap: 6 }}>
                <RequestChip expiresAt={request.expiresAt} />
                <AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} size={18} />
              </View>
            }
          />
          <RouteLine from={request.pickup.address} to={request.dropoff.address} />
          {ride.departureAt ? <Txt size={12} color={palette.muted}>{formatDateTime(ride.departureAt, rtl)}</Txt> : null}
        </Card>
      ))}
    </>
  );
}

/** Passenger requests (FR15, UC-14): a card per request; it opens the request page to accept or reject. */
export function RequestsScreen() {
  const requests = usePendingRequests();
  return (
    <PageScroll onRefresh={() => void requests.reload()}>
      <RequestsList requests={requests} />
    </PageScroll>
  );
}

/** A refusal while answering a request: the message, and a reload when the request is gone (expired, answered, ride full). */
export function answerFailure(failure: unknown, tr: (en: string, ar: string) => string, reload: () => void): string {
  if (failure instanceof ApiError && ["RIDE_FULL", "REQUEST_EXPIRED", "NOT_PENDING", "NOT_FOUND"].includes(failure.code)) reload();
  return errorMessage(failure, tr);
}
