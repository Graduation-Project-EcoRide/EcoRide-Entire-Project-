/** Date ranges of the reports page, all in Jordan calendar dates ("YYYY-MM-DD"), made from a "today" the caller gives. */
export interface DateRange {
  from: string;
  to: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const day = (y: number, m: number, d: number): string => `${String(y)}-${pad(m)}-${pad(d)}`;
const lastDayOf = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const parts = (iso: string): { y: number; m: number; d: number } => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) });

/** From the first of the month of `today` to `today`. */
export function thisMonth(today: string): DateRange {
  const { y, m } = parts(today);
  return { from: day(y, m, 1), to: today };
}

/** The whole previous calendar month. */
export function lastMonth(today: string): DateRange {
  const { y, m } = parts(today);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return { from: day(py, pm, 1), to: day(py, pm, lastDayOf(py, pm)) };
}

/** From 1 January of the year of `today` to `today`. */
export function thisYear(today: string): DateRange {
  return { from: day(parts(today).y, 1, 1), to: today };
}

/** Is it a real calendar date written "YYYY-MM-DD"? */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { y, m, d } = parts(value);
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDayOf(y, m);
}

/** The calendar months a range touches, each clipped to the range, oldest first: [{ from: "2026-11-15", to: "2026-11-30" }, ...]. */
export function monthsOf(range: DateRange): (DateRange & { label: string })[] {
  const out: (DateRange & { label: string })[] = [];
  let { y, m } = parts(range.from);
  const end = parts(range.to);
  while (y < end.y || (y === end.y && m <= end.m)) {
    const first = day(y, m, 1);
    const last = day(y, m, lastDayOf(y, m));
    out.push({ from: first < range.from ? range.from : first, to: last > range.to ? range.to : last, label: `${String(y)}-${pad(m)}` });
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
