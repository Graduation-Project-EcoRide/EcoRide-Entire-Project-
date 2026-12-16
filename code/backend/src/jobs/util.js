// Helpers shared by the scheduled jobs. Every job is `async (pool, now)` and never reads the clock itself, so tests choose `now`.
const { withTransaction } = require('../db/tx');

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

// Runs fn(conn, id) for each id, each in its OWN transaction, so one bad item cannot undo or block the others.
// Returns { done: [results], failed: [{ id, error }] }. A job reports failures instead of throwing, so a nightly run keeps going.
async function eachInTransaction(pool, ids, fn) {
  const done = [], failed = [];
  for (const id of ids) {
    try { done.push(await withTransaction(pool, conn => fn(conn, id))); }
    catch (err) { failed.push({ id, error: err.code ? `${err.code}: ${err.message}` : err.message }); }
  }
  return { done, failed };
}

// `date` minus whole calendar months, in UTC, clamped like MySQL's INTERVAL ... MONTH (31 March - 1 month = 28/29 February).
function subtractMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

// 'YYYY-MM-DD' of a Date, in UTC.
const utcDate = d => d.toISOString().slice(0, 10);
const addDays = (date, days) => new Date(date.getTime() + days * 24 * HOUR);

module.exports = { eachInTransaction, subtractMonths, utcDate, addDays, HOUR, MIN };
