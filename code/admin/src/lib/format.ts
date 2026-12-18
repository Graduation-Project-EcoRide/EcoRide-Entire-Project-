/**
 * How the dashboard shows the backend's values (roadmap A-2.3 and A-2.4). Money arrives as a string with 2 decimals and rates with
 * 3, and is shown as it is: it is never parsed into a number. Times arrive in UTC and are shown in Jordan time (Asia/Amman), never in
 * the browser's own zone. Latin digits, like the mobile app.
 */
export const JORDAN_TIME_ZONE = 'Asia/Amman';

const MONEY = /^-?\d+(\.\d+)?$/;

/** "12.50" -> "12.50 JOD". A value that is not an amount is shown as a dash, never as NaN. */
export function formatMoney(amount: string | null | undefined): string {
  return amount !== null && amount !== undefined && MONEY.test(amount) ? `${amount} JOD` : '—';
}

/** "0.025" -> "0.025 JOD/km". */
export function formatRate(rate: string | null | undefined): string {
  return rate !== null && rate !== undefined && MONEY.test(rate) ? `${rate} JOD/km` : '—';
}

const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: JORDAN_TIME_ZONE,
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const dateOnly = new Intl.DateTimeFormat('en-GB', { timeZone: JORDAN_TIME_ZONE, year: 'numeric', month: 'short', day: '2-digit' });
const dayParts = new Intl.DateTimeFormat('en-CA', { timeZone: JORDAN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

const toDate = (iso: string | null | undefined): Date | null => {
  if (iso === null || iso === undefined) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "2026-12-17T20:30:00.000Z" -> "17 Dec 2026, 23:30" (Jordan time, UTC+3). */
export function formatDateTime(iso: string | null | undefined): string {
  const d = toDate(iso);
  return d ? dateTime.format(d) : '—';
}

/** The Jordan calendar date of a moment: "2026-12-17T21:30:00Z" is already 18 December in Jordan. */
export function formatDate(iso: string | null | undefined): string {
  const d = toDate(iso);
  return d ? dateOnly.format(d) : '—';
}

/**
 * How long something has been waiting, for a queue: "less than a minute", "12 min", "5 h 12 min", "2 days 3 h". A moment in the future
 * (the server's clock a little ahead of this computer's) counts as just now.
 */
export function formatWait(iso: string | null | undefined, now: Date): string {
  const d = toDate(iso);
  if (!d) return '—';
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return hours % 24 === 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : `${days} ${days === 1 ? 'day' : 'days'} ${hours % 24} h`;
}

/** The Jordan calendar date as the reports endpoints take it: "YYYY-MM-DD". */
export function jordanDay(date: Date): string {
  return dayParts.format(date);
}

const zoneClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: JORDAN_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * The moment a Jordan calendar day starts, as a UTC ISO string, for the filters that take a time ("2026-12-18" -> the midnight of
 * Jordan). The zone's offset on that day is read from Intl, not written down, so a change of the Jordan rules needs no change here.
 */
export function jordanDayStart(day: string): string {
  const guess = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(guess)) throw new RangeError(`Not a date: ${day}`);
  const part = (type: string): number => Number(zoneClock.formatToParts(new Date(guess)).find((p) => p.type === type)?.value);
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return new Date(guess - (shown - guess)).toISOString();
}

/** The day after a "YYYY-MM-DD" day (the excluded end of a range that includes the last day). */
export function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * A date and time picked in Jordan time ("2026-12-20", "22:30") as the UTC ISO string the server takes. The offset is read from Intl for
 * that moment, like jordanDayStart, and the result is checked against the clock so a time that does not exist (a clock change) is refused.
 */
export function jordanDateTime(day: string, time: string): string {
  const guess = Date.parse(`${day}T${time}:00Z`);
  if (Number.isNaN(guess)) throw new RangeError(`Not a date and time: ${day} ${time}`);
  const part = (type: string): number => Number(zoneClock.formatToParts(new Date(guess)).find((p) => p.type === type)?.value);
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return new Date(guess - (shown - guess)).toISOString();
}
