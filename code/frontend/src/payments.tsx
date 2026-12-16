/** After the trip (Phase 10; FR09, FR12, FR17, FR19, UC-05, UC-09): paying, the cash confirmations and the ratings, for both roles. */
import { useState } from "react";
import { View } from "react-native";
import type { Booking } from "./api/bookings";
import { ApiError } from "./api/client";
import { errorMessage } from "./api/errors";
import { formatMoney } from "./api/format";
import { confirmCash, payBooking, pendingRatings, rateBooking, reportUnpaid } from "./api/payments";
import { Button, Card, Field, Notice, Txt } from "./components/primitives";
import { ChoiceChips } from "./components/shared";
import { useLocale } from "./i18n/LocaleContext";
import { useServerData } from "./realtime/useSocket";
import { useNavigation } from "./state/NavigationContext";
import { palette } from "./theme";

const REVIEW_MAX = 500;
const characters = (text: string) => [...text].length;

/** A completed booking whose fare is not paid yet. */
export const unpaid = (booking: Booking) => booking.status === "completed" && booking.paymentStatus === "unpaid";

/** 1 to 5 stars and an optional review (up to 500 characters, an emoji counts as one), sent once. */
export function RateTrip({ bookingId, name, onRated }: { bookingId: number; name: string; onRated: () => void }) {
  const { tr } = useLocale();
  const [stars, setStars] = useState<"" | "1" | "2" | "3" | "4" | "5">("");
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const send = async () => {
    if (stars === "") {
      setMessage(tr("Choose 1 to 5 stars.", "اختر من 1 إلى 5 نجوم."));
      return;
    }
    setBusy(true);
    try {
      await rateBooking(bookingId, Number(stars), review);
      onRated();
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: 10 }}>
      <Txt size={14} weight="700">{tr(`Rate your trip with ${name}`, `قيّم رحلتك مع ${name}`)}</Txt>
      <ChoiceChips options={(["1", "2", "3", "4", "5"] as const).map((value) => ({ value, label: `${value}★` }))} value={stars} onSelect={setStars} variant="chip" />
      <Field
        label={tr("Review (optional)", "مراجعة (اختياري)")}
        placeholder={tr("How was the trip?", "كيف كانت الرحلة؟")}
        value={review}
        onChangeText={(text) => setReview([...text].slice(0, REVIEW_MAX).join(""))}
        multiline
      />
      <Txt size={11} color={palette.muted}>{characters(review)}/{REVIEW_MAX}</Txt>
      {message ? <Notice>{message}</Notice> : null}
      <Button title={busy ? tr("Sending…", "جارٍ الإرسال…") : tr("Send rating", "إرسال التقييم")} disabled={busy} onPress={() => void send()} />
    </View>
  );
}

/** The passenger's part after the drop-off: pay a wallet fare after a top-up, or confirm a cash payment. */
export function PassengerPayment({ booking, onChanged }: { booking: Booking; onChanged: () => void }) {
  const { tr } = useLocale();
  const { go } = useNavigation();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [lowBalance, setLowBalance] = useState(false);
  if (!unpaid(booking)) return null;

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setLowBalance(false);
    try {
      await action();
      setMessage(done);
      onChanged();
    } catch (error) {
      setMessage(errorMessage(error, tr));
      setLowBalance(error instanceof ApiError && error.code === "INSUFFICIENT_BALANCE");
    }
    setBusy(false);
  };

  return (
    <Card>
      <Txt size={16} weight="800" color="accent">{tr("Payment due", "الدفع مستحق")}</Txt>
      <Txt size={13} color={palette.muted}>
        {booking.paymentMethod === "wallet"
          ? tr(`Your wallet could not cover the ${formatMoney(booking.fare ?? "0.00", tr)} fare. Top up, then pay.`, `لم تكفِ محفظتك لأجرة ${formatMoney(booking.fare ?? "0.00", tr)}. اشحنها ثم ادفع.`)
          : tr(`Pay ${formatMoney(booking.fare ?? "0.00", tr)} to the driver in cash, then confirm here.`, `ادفع ${formatMoney(booking.fare ?? "0.00", tr)} للسائق نقداً ثم أكّد هنا.`)}
      </Txt>
      {message ? <Notice>{message}</Notice> : null}
      {lowBalance ? <Button title={tr("Open wallet", "فتح المحفظة")} secondary onPress={() => go("wallet")} /> : null}
      {booking.paymentMethod === "wallet" ? (
        <Button title={tr("Pay now", "ادفع الآن")} disabled={busy} onPress={() => void run(() => payBooking(booking.id), tr("Paid. Thank you.", "تم الدفع. شكراً لك."))} />
      ) : (
        <Button title={tr("I paid in cash", "دفعت نقداً")} disabled={busy} onPress={() => void run(() => confirmCash(booking.id), tr("Thank you. The driver is asked to confirm.", "شكراً. طُلب من السائق التأكيد."))} />
      )}
    </Card>
  );
}

/** The driver's part of a cash fare: confirm it was received, or report it was not (after the passenger confirmed; Support decides within 3 days). */
export function DriverPayment({ booking, onChanged }: { booking: Booking; onChanged: () => void }) {
  const { tr } = useLocale();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!unpaid(booking) || booking.paymentMethod !== "cash") return null;

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      setMessage(done);
      onChanged();
    } catch (error) {
      setMessage(errorMessage(error, tr));
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: 8 }}>
      <Txt size={13} color={palette.muted}>
        {tr(`Cash fare ${formatMoney(booking.fare ?? "0.00", tr)}. If the passenger says they paid and you did not get it, report it: Support reviews it within 3 days.`, `أجرة نقدية ${formatMoney(booking.fare ?? "0.00", tr)}. إذا قال الراكب إنه دفع ولم تستلم، أبلغ عن ذلك: يراجعه الدعم خلال 3 أيام.`)}
      </Txt>
      {message ? <Notice>{message}</Notice> : null}
      <Button tone="teal" title={tr("Confirm cash received", "تأكيد استلام النقد")} compact disabled={busy} onPress={() => void run(() => confirmCash(booking.id), tr("Thank you. The fare is confirmed.", "شكراً. تم تأكيد الأجرة."))} />
      <Button tone="teal" secondary title={tr("Report not paid", "الإبلاغ عن عدم الدفع")} compact disabled={busy} onPress={() => void run(() => reportUnpaid(booking.id), tr("Reported. Support will review it within 3 days.", "تم الإبلاغ. سيراجعه الدعم خلال 3 أيام."))} />
    </View>
  );
}

/** The paid trips not rated yet (RATE_TRIP and `GET /ratings/pending`): on the passenger's Home and the driver's Activity tab. */
export function PendingRatings({ title }: { title?: readonly [string, string] } = {}) {
  const { tr } = useLocale();
  const { data, reload } = useServerData(pendingRatings, { notifications: /^(RATE_TRIP|FARE_PAID)/ });
  const [open, setOpen] = useState<number | null>(null);
  if (!data || data.length === 0) return null;
  const [en, ar] = title ?? ["Rate your trips", "قيّم رحلاتك"];
  return (
    <Card>
      <Txt size={16} weight="800" color="accent">{tr(en, ar)}</Txt>
      {data.map((item) =>
        item.bookingId === undefined ? null : open === item.bookingId ? (
          <RateTrip key={item.bookingId} bookingId={item.bookingId} name={item.otherUser?.fullName ?? "—"} onRated={() => { setOpen(null); void reload(); }} />
        ) : (
          <Button key={item.bookingId} title={tr(`Rate ${item.otherUser?.fullName ?? "—"}`, `قيّم ${item.otherUser?.fullName ?? "—"}`)} secondary compact onPress={() => setOpen(item.bookingId ?? null)} />
        ),
      )}
    </Card>
  );
}
