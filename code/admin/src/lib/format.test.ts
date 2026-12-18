import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatMoney, formatRate, formatWait, jordanDay, jordanDateTime, jordanDayStart, nextDay } from './format';

describe('money', () => {
  it('is shown exactly as the server sent it, with JOD', () => {
    expect(formatMoney('12.50')).toBe('12.50 JOD');
    expect(formatMoney('0.05')).toBe('0.05 JOD');
    expect(formatMoney('-3.00')).toBe('-3.00 JOD');
    expect(formatMoney('0.10')).toBe('0.10 JOD'); // never turned into 0.1
  });
  it('shows a dash for a missing or invalid amount, never NaN', () => {
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(undefined)).toBe('—');
    expect(formatMoney('abc')).toBe('—');
    expect(formatMoney('')).toBe('—');
  });
  it('shows a rate with its three decimals', () => {
    expect(formatRate('0.025')).toBe('0.025 JOD/km');
    expect(formatRate(null)).toBe('—');
  });
});

describe('Jordan time (UTC+3, no daylight saving since 2022)', () => {
  it('shows a UTC moment in Jordan time', () => {
    expect(formatDateTime('2026-12-17T20:30:00.000Z')).toBe('17 Dec 2026, 23:30');
  });
  it('rolls over midnight in Jordan time, not in the browser zone', () => {
    expect(formatDateTime('2026-12-17T21:30:00.000Z')).toBe('18 Dec 2026, 00:30');
    expect(formatDate('2026-12-17T21:30:00.000Z')).toBe('18 Dec 2026');
  });
  it('shows the summer time of Jordan the same way (still UTC+3)', () => {
    expect(formatDateTime('2026-07-01T12:00:00.000Z')).toBe('01 Jul 2026, 15:00');
  });
  it('shows a dash for a missing or invalid time', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('not a date')).toBe('—');
    expect(formatDate(undefined)).toBe('—');
  });
  it('gives the Jordan calendar day the reports endpoints take', () => {
    expect(jordanDay(new Date('2026-12-17T20:59:59Z'))).toBe('2026-12-17');
    expect(jordanDay(new Date('2026-12-17T21:00:00Z'))).toBe('2026-12-18');
  });
});

describe('how long something has waited', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  it('says it in the largest sensible units', () => {
    expect(formatWait(before(0), now)).toBe('less than a minute');
    expect(formatWait(before(1), now)).toBe('1 min');
    expect(formatWait(before(59), now)).toBe('59 min');
    expect(formatWait(before(60), now)).toBe('1 h');
    expect(formatWait(before(312), now)).toBe('5 h 12 min');
    expect(formatWait(before(24 * 60), now)).toBe('1 day');
    expect(formatWait(before(24 * 60 + 3 * 60), now)).toBe('1 day 3 h');
    expect(formatWait(before(2 * 24 * 60 + 3 * 60 + 30), now)).toBe('2 days 3 h');
  });
  it('counts a moment in the future as just now, and shows a dash for a missing or invalid time', () => {
    expect(formatWait(before(-5), now)).toBe('less than a minute');
    expect(formatWait(null, now)).toBe('—');
    expect(formatWait('nope', now)).toBe('—');
  });
});

describe('Jordan day boundaries', () => {
  it('the day starts at 21:00 UTC of the day before (UTC+3)', () => {
    expect(jordanDayStart('2026-12-18')).toBe('2026-12-17T21:00:00.000Z');
  });
  it('the next day crosses month and year ends', () => {
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
  it('refuses something that is not a date', () => {
    expect(() => jordanDayStart('soon')).toThrow(RangeError);
  });
});

describe('A date and time picked in Jordan time', () => {
  it('is sent as UTC, three hours earlier (UTC+3)', () => {
    expect(jordanDateTime('2026-12-20', '22:30')).toBe('2026-12-20T19:30:00.000Z');
    expect(jordanDateTime('2026-12-20', '01:15')).toBe('2026-12-19T22:15:00.000Z');
  });
  it('refuses something that is not a date and time', () => {
    expect(() => jordanDateTime('nope', '10:00')).toThrow(RangeError);
  });
});
