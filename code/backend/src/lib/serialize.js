// Small converters the serializers use (backend roadmap Part C3 formats).
const { toCents, fromCents } = require('../db/money');

// DATETIME -> ISO string in UTC, or null.
const iso = d => (d === null || d === undefined ? null : new Date(d).toISOString());

// DATE -> 'YYYY-MM-DD', or null. mysql2 returns DATE as a Date at UTC midnight (the pool runs with timezone 'Z'),
// and some repositories already return the string.
const dateOnly = d => {
  if (d === null || d === undefined) return null;
  return typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10);
};

// DECIMAL money (a string from mysql2) -> a string with 2 decimals, or null.
const money = v => (v === null || v === undefined ? null : fromCents(toCents(String(v))));

const point = (lng, lat) => (lng === null || lng === undefined ? null : { lng: Number(lng), lat: Number(lat) });

// A coordinate rounded to 6 decimals (about 0.1 m). MySQL returns 31.95 as 31.949999999999996 after the round trip through a POINT; OSRM itself
// works with 6 decimals, so nothing is lost. Used wherever a stored coordinate goes back out (API answers, OSRM requests).
const coord6 = n => Math.round(Number(n) * 1e6) / 1e6;

module.exports = { iso, dateOnly, money, point, coord6 };
