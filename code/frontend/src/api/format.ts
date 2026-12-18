/**
 * How the app shows the backend's values: money is a 2-decimal string in JOD (never parsed into a float for
 * arithmetic), times arrive in UTC and are shown in Jordan time. Latin digits in both languages, like the rest of the app.
 */
type Tr = (en: string, ar: string) => string;

/** "12.50" -> "12.50 JOD" / "12.50 دينار". */
export function formatMoney(amount: string, tr: Tr): string {
  return tr(`${amount} JOD`, `${amount} دينار`);
}

/** A ledger amount with its sign: "10.00" -> "+10.00 JOD", "-4.00" -> "−4.00 JOD" (a real minus sign). */
export function formatSignedMoney(amount: string, tr: Tr): string {
  const negative = amount.startsWith("-");
  const digits = negative ? amount.slice(1) : amount;
  return `${negative ? "−" : "+"}${formatMoney(digits, tr)}`;
}

/** A calendar date as sent and returned by the backend ("2033-12-31"), written out: "31 Dec 2033". */
export function formatDate(date: string, rtl: boolean): string {
  try {
    return new Intl.DateTimeFormat(rtl ? "ar-JO-u-nu-latn" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(date + "T00:00:00Z"));
  } catch {
    return date;
  }
}

/** The calendar date a person sees in a date dialog, as the backend wants it: "YYYY-MM-DD" (the device's own calendar day). */
export function toDateOnly(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A UTC time as a Jordan date and time, for example "12 Dec 2026, 10:05" / "12 ديسمبر 2026، 10:05". */
export function formatDateTime(iso: string, rtl: boolean): string {
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(rtl ? "ar-JO-u-nu-latn" : "en-GB", {
      timeZone: "Asia/Amman",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

/** A UTC time as the Jordan clock time, for example "10:05" (with `seconds`, "10:05:30"). */
export function formatTime(iso: string, rtl: boolean, seconds = false): string {
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(rtl ? "ar-JO-u-nu-latn" : "en-GB", { timeZone: "Asia/Amman", hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hourCycle: "h23" }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

/** The energy cost of a whole route: the rate per km (3 decimals, "0.025") times the kilometres, in JOD with 2 decimals. */
export function estimateFare(ratePerKm: string, distanceKm: number): string {
  const millisPerKm = Math.round(Number(ratePerKm) * 1000);
  const cents = Math.round((millisPerKm * distanceKm) / 10);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * The most one passenger pays for `distanceKm` of a route at `ratePerKm` (FR21 maximum, F56): half the cost (only the driver and this
 * passenger share it), rounded to the nearest 0.05 with halves up, never below 0.05. The same rule as the backend's fareRange.
 */
export function maxPassengerShare(ratePerKm: string, distanceKm: number): string {
  const millisPerKm = Math.round(Number(ratePerKm) * 1000);
  const halfCents = (millisPerKm * Math.round(distanceKm * 100)) / 2000; // hundredths of a km x thousandths of a JOD -> cents
  const cents = Math.max(Math.floor((halfCents * 2 + 5) / 10) * 5, 5);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** A walking distance: metres under 1 km ("350 m"), else km with one decimal ("1.2 km"). */
export function formatDistance(metres: number, tr: Tr): string {
  return metres < 1000 ? tr(`${Math.round(metres)} m`, `${Math.round(metres)} م`) : tr(`${(metres / 1000).toFixed(1)} km`, `${(metres / 1000).toFixed(1)} كم`);
}
