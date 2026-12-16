/** What the booking screens share (Phase 7): status texts, the fare, the rating line, the time left, and the person row. */
import { useEffect, useState } from "react";
import type { Booking, SearchItem } from "./api/bookings";
import { formatMoney } from "./api/format";
import { Chip, Txt } from "./components/primitives";
import { InfoRow, PersonRow } from "./components/shared";
import { UserPhoto } from "./components/UserPhoto";
import { useLocale } from "./i18n/LocaleContext";
import { palette } from "./theme";
import { getInitials } from "./utils";

type Tr = (en: string, ar: string) => string;

const STATUS: Record<Booking["status"], readonly [string, string, "amber" | "green" | "teal" | "gray"]> = {
  pending: ["Pending", "قيد الانتظار", "amber"],
  accepted: ["Booked", "محجوزة", "green"],
  on_board: ["On board", "على متن الرحلة", "green"],
  completed: ["Completed", "مكتملة", "green"],
  rejected: ["Declined", "مرفوضة", "gray"],
  expired: ["Expired", "منتهية", "gray"],
  cancelled: ["Cancelled", "ملغاة", "gray"],
  no_show: ["No-show", "عدم حضور", "gray"],
};

/** The status of a booking as a chip: a completed trip whose fare is not paid yet reads "Payment due". */
export function BookingChip({ booking }: { booking: Pick<Booking, "status" | "paymentStatus"> }) {
  const { tr } = useLocale();
  if (booking.status === "completed" && (booking.paymentStatus === "unpaid" || booking.paymentStatus === "disputed")) {
    return <Chip label={tr("Payment due", "الدفع مستحق")} tone="amber" />;
  }
  const [en, ar, tone] = STATUS[booking.status];
  return <Chip label={tr(en, ar)} tone={tone} />;
}

/** "12.50 JOD", or "12.50 – 14.00 JOD" when the fare depends on the route driven (FR21). */
export function fareRangeText(range: { min?: string; max?: string }, tr: Tr): string {
  const { min, max } = range;
  if (!min) return "—";
  if (!max || min === max) return formatMoney(min, tr);
  return `${formatMoney(min, tr).replace(/ (JOD|دينار)$/, "")} – ${formatMoney(max, tr)}`;
}

/** "★ 4.5 (3)", or "New" for someone nobody rated yet. */
export function ratingText(rating: { average?: number | null; count?: number } | undefined, tr: Tr): string {
  if (!rating || rating.average == null || !rating.count) return tr("New", "جديد");
  return `★ ${rating.average.toFixed(1)} (${rating.count})`;
}

/** A person (a driver, a passenger): the photo or initials, the name and the rating. `trailing` is shown at the end of the row. */
export function PersonLine({ person, trailing, size = 42 }: { person: SearchItem["driver"] | undefined; trailing?: React.ReactNode; size?: number }) {
  const { tr } = useLocale();
  const name = person?.fullName ?? "—";
  return (
    <PersonRow avatar={<UserPhoto photoUrl={person?.photoUrl} initials={getInitials(name, 2)} size={size} />} trailing={trailing}>
      <Txt size={16} weight="700">{name}</Txt>
      <Txt size={12} color={palette.muted}>{ratingText(person?.rating, tr)}</Txt>
    </PersonRow>
  );
}

/** The time left until `iso`, redrawn every 30 seconds: "2 h 10 min", "45 min", or null once it has passed. */
export function useTimeLeft(iso: string | null | undefined): string | null {
  const { tr } = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!iso) return null;
  const minutes = Math.floor((new Date(iso).getTime() - now) / 60_000);
  if (minutes < 0) return null;
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? tr(`${hours} h ${minutes % 60} min`, `${hours} س ${minutes % 60} د`) : tr(`${minutes} min`, `${minutes} د`);
}

/** One label and its value on a line. */
export function Line({ label, value }: { label: string; value: string }) {
  return (
    <InfoRow>
      <Txt size={13} color={palette.muted}>{label}</Txt>
      <Txt size={14} weight="700" style={{ flexShrink: 1 }}>{value}</Txt>
    </InfoRow>
  );
}
