import { useState } from "react";
import { View } from "react-native";
import { listMyBookings, type Booking } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../../api/format";
import { createTicket, myTickets, type SupportCategory, type TicketSummary } from "../../api/support";
import { Button, Card, Chip, Field, Notice, PageScroll, Txt } from "../../components/primitives";
import { AppIcon, ChoiceChips, UploadBox } from "../../components/shared";
import { SUPPORT_TEXT_MAX_LENGTH } from "../../constants";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { chooseDocument } from "../driver/driverFormParts";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useSession } from "../../state/SessionContext";
import { palette } from "../../theme";
import { validateSupportText } from "../../validation";

type Tr = (en: string, ar: string) => string;

/** The backend's 5 categories (D4). A cash or no-show dispute must name its booking. */
const CATEGORIES: [SupportCategory, string, string][] = [
  ["ride_dispute", "A ride", "رحلة"],
  ["payment_issue", "A payment", "دفع"],
  ["cash_dispute", "A cash payment", "دفع نقدي"],
  ["no_show_dispute", "A no-show", "عدم حضور"],
  ["account_problem", "My account", "حسابي"],
];
const needsBooking = (category: SupportCategory) => category === "cash_dispute" || category === "no_show_dispute";

export const ticketStatus = (status: TicketSummary["status"] | undefined, tr: Tr) =>
  status === "resolved" ? tr("Resolved", "محلول") : status === "on_hold" ? tr("On hold", "معلّق") : status === "escalated" ? tr("Escalated", "مُصعّد") : status === "merged" ? tr("Merged", "مدموج") : tr("Open", "مفتوح");

export const ticketCategory = (category: string | undefined, tr: Tr) => {
  if (category === "sos") return tr("Emergency (SOS)", "طوارئ (SOS)");
  const found = CATEGORIES.find(([value]) => value === category);
  return found ? tr(found[1], found[2]) : tr("Review", "مراجعة");
};

/** The bookings a request can be about: the active ones and the latest that ended (passenger). */
async function recentBookings(): Promise<Booking[]> {
  const [active, past] = await Promise.all([listMyBookings("active"), listMyBookings("past")]);
  return [...active, ...past].slice(0, 8);
}

/**
 * Help and support (UC-08, FR22): a request in one of the backend's categories, about a booking or a ride when needed, with an optional
 * photo or PDF. The answer's number is the reference. Below, the user's requests; each opens with its status and resolution.
 */
export function SupportScreen() {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { isDriver } = useSession();
  const state = useAppState();
  const { supportCategory, setSupportCategory, supportDescription, setSupportDescription, supportEvidence, setSupportEvidence, supportBookingId, setSupportBookingId, supportRideId, setSupportRideId, setSelectedTicketId } = state;
  const tickets = useServerData(myTickets, { notifications: /^TICKET_/ });
  const bookings = useServerData(() => (isDriver ? Promise.resolve([] as Booking[]) : recentBookings()));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const send = async () => {
    const check = validateSupportText(supportDescription);
    if (!check.ok) {
      setMessage(check.reason === "empty" ? tr("Describe the problem first.", "صف المشكلة أولاً.") : tr("The description can have at most 5000 characters.", "يمكن أن يحتوي الوصف على 5000 حرف كحد أقصى."));
      return;
    }
    if (needsBooking(supportCategory) && supportBookingId === null) {
      setMessage(tr("Choose the booking this is about.", "اختر الحجز المعني."));
      return;
    }
    setBusy(true);
    try {
      const ticket = await createTicket({
        category: supportCategory,
        description: supportDescription.trim(),
        ...(supportBookingId !== null ? { bookingId: supportBookingId } : {}),
        ...(supportRideId !== null && supportBookingId === null ? { rideId: supportRideId } : {}),
        ...(supportEvidence ? { evidenceUri: supportEvidence.uri } : {}),
      });
      setMessage(tr(`Request #${ticket.id} received. We will answer here.`, `تم استلام الطلب رقم ${ticket.id}. سنرد هنا.`));
      setSupportDescription("");
      setSupportEvidence(null);
      setSupportBookingId(null);
      setSupportRideId(null);
      void tickets.reload();
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  const bookingOptions = (bookings.data ?? []).map((booking) => ({
    value: String(booking.id),
    label: `#${booking.id} · ${booking.ride.departureAt ? formatDateTime(booking.ride.departureAt, rtl) : booking.pickup.address}`,
  }));

  return (
    <PageScroll>
      <Card>
        <Txt size={17} weight="800" color="accent">{tr("What can we help with?", "بماذا يمكننا مساعدتك؟")}</Txt>
        <ChoiceChips variant="chip" options={CATEGORIES.map(([value, en, ar]) => ({ value, label: tr(en, ar) }))} value={supportCategory} onSelect={setSupportCategory} />
        {supportRideId !== null && supportBookingId === null ? <Txt size={12} color={palette.muted}>{tr(`About ride #${supportRideId}`, `بخصوص الرحلة رقم ${supportRideId}`)}</Txt> : null}
        {bookingOptions.length > 0 ? (
          <>
            <Txt size={13} weight="700">{needsBooking(supportCategory) ? tr("The booking (required)", "الحجز (مطلوب)") : tr("The booking (optional)", "الحجز (اختياري)")}</Txt>
            <ChoiceChips variant="chip" options={bookingOptions} value={supportBookingId === null ? "" : String(supportBookingId)} onSelect={(value) => setSupportBookingId(supportBookingId === Number(value) ? null : Number(value))} />
          </>
        ) : supportBookingId !== null ? (
          <Txt size={12} color={palette.muted}>{tr(`About booking #${supportBookingId}`, `بخصوص الحجز رقم ${supportBookingId}`)}</Txt>
        ) : null}
        <Field
          label={tr("Describe the issue", "صف المشكلة")}
          placeholder={tr("Tell us what happened…", "أخبرنا بما حدث…")}
          value={supportDescription}
          onChangeText={(text) => setSupportDescription([...text].slice(0, SUPPORT_TEXT_MAX_LENGTH).join(""))}
          multiline
        />
        <UploadBox onPress={() => void chooseDocument(setSupportEvidence, setMessage, tr)}>
          <AppIcon name="attach-outline" color="accent" size={21} />
          <View style={{ flex: 1 }}>
            <Txt size={13} weight="700">{supportEvidence ? supportEvidence.name : tr("Add evidence (optional)", "إضافة إثبات (اختياري)")}</Txt>
            <Txt size={11} color={palette.muted}>{tr("A photo or a PDF, up to 5 MB", "صورة أو ملف PDF حتى 5 ميغابايت")}</Txt>
          </View>
        </UploadBox>
        {message ? <Notice>{message}</Notice> : null}
        <Button title={busy ? tr("Sending…", "جارٍ الإرسال…") : tr("Send request", "إرسال الطلب")} disabled={busy} onPress={() => void send()} />
      </Card>
      <Txt size={19} weight="700">{tr("My requests", "طلباتي")}</Txt>
      {tickets.data?.length === 0 ? <Txt size={13} color={palette.muted}>{tr("No requests yet.", "لا توجد طلبات بعد.")}</Txt> : null}
      {(tickets.data ?? []).map((ticket) => (
        <Card key={ticket.id} onPress={() => { setSelectedTicketId(ticket.id); go("ticket"); }}>
          <View style={{ flexDirection: rtl ? "row-reverse" : "row", justifyContent: "space-between", alignItems: "center" }}>
            <Txt size={14} weight="700">#{ticket.id} · {ticketCategory(ticket.category, tr)}</Txt>
            <Chip label={ticketStatus(ticket.status, tr)} tone={ticket.status === "resolved" ? "green" : "amber"} />
          </View>
          <Txt size={12} color={palette.muted}>{formatDateTime(ticket.createdAt, rtl)}</Txt>
        </Card>
      ))}
    </PageScroll>
  );
}
