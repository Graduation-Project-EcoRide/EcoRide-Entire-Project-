import { getTicket } from "../../api/support";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../../api/format";
import { Line } from "../../bookings";
import { Card, Chip, Notice, PageScroll, Txt } from "../../components/primitives";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { palette } from "../../theme";
import { ticketCategory, ticketStatus } from "./SupportScreen";

/** One support request: its reference, category, status, what was written and, once resolved, the resolution. Refreshes on TICKET_UPDATED and TICKET_RESOLVED. */
export function TicketScreen() {
  const { tr, rtl } = useLocale();
  const { selectedTicketId } = useAppState();
  const id = selectedTicketId ?? 0;
  const { data, error } = useServerData(() => getTicket(id), { notifications: /^TICKET_/, key: id });
  if (!data) return <PageScroll>{error ? <Notice>{errorMessage(error, tr)}</Notice> : <Txt size={14} color={palette.muted}>{tr("Loading…", "جارٍ التحميل…")}</Txt>}</PageScroll>;
  return (
    <PageScroll>
      <Card>
        <Txt size={18} weight="800" color="accent">{tr(`Request #${data.id ?? id}`, `الطلب رقم ${data.id ?? id}`)}</Txt>
        <Chip label={ticketStatus(data.status, tr)} tone={data.status === "resolved" ? "green" : "amber"} />
        <Line label={tr("About", "الموضوع")} value={ticketCategory(data.category, tr)} />
        {data.createdAt ? <Line label={tr("Sent", "أُرسل")} value={formatDateTime(data.createdAt, rtl)} /> : null}
        {data.bookingId ? <Line label={tr("Booking", "الحجز")} value={`#${data.bookingId}`} /> : null}
        {data.description ? <Txt size={14}>{data.description}</Txt> : null}
      </Card>
      <Card>
        <Txt size={16} weight="800" color="accent">{tr("Answer", "الرد")}</Txt>
        <Txt size={14} color={data.resolution ? palette.text : palette.muted}>{data.resolution ?? tr("Support has not answered yet. You will be notified.", "لم يرد الدعم بعد. سيصلك إشعار.")}</Txt>
      </Card>
    </PageScroll>
  );
}
