// Jordan calendar dates (D6). Times are stored in UTC; "a day" for users means a day in Asia/Amman.
// The UTC offset is read from Intl for each date, never hard-coded.
const ZONE = 'Asia/Amman';

const DATE_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const PARTS_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

// The calendar date in Jordan of a moment: 'YYYY-MM-DD'.
const ammanToday = now => DATE_FMT.format(now);

// Minutes Amman is ahead of UTC at the moment `date`.
function offsetMinutes(date) {
  const p = Object.fromEntries(PARTS_FMT.formatToParts(date).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

// Midnight in Amman on that date, as a UTC Date.
function ammanMidnightUtc(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new RangeError(`Not a YYYY-MM-DD date: ${dateStr}`);
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  let t = guess.getTime() - offsetMinutes(guess) * 60000;
  t = guess.getTime() - offsetMinutes(new Date(t)) * 60000; // second pass in case the offset differs at that moment
  return new Date(t);
}

// [startUtc, endUtc) of a Jordan calendar date.
function ammanDayRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return { startUtc: ammanMidnightUtc(dateStr), endUtc: ammanMidnightUtc(next) };
}

// "2 Dec 2026, 21:00" in Jordan time (notification texts).
const WHEN_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, dateStyle: 'medium', timeStyle: 'short' });
const formatAmman = date => WHEN_FMT.format(date);

module.exports = { formatAmman, ammanToday, ammanDayRange, ammanMidnightUtc, ZONE };
