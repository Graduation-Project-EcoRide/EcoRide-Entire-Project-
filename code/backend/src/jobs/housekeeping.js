// Daily and nightly jobs: driver re-verification, late-cancellation flags, and purging old chat and OTP rows (FR01, FR18, FR12, O3).
// Each is `async (pool, now)` and safe to run again.
const { withTransaction } = require('../db/tx');
const driverRepo = require('../db/driverRepo');
const bookingRepo = require('../db/bookingRepo');
const ticketRepo = require('../db/ticketRepo');
const messageRepo = require('../db/messageRepo');
const otpRepo = require('../db/otpRepo');
const { cancelUpcomingRidesOfDriver } = require('../services/suspension');
const { eachInTransaction, subtractMonths, utcDate, addDays, HOUR } = require('./util');
const { REVERIFY_REMINDER_DAYS, LATE_CANCEL_FLAG_COUNT, LATE_CANCEL_FLAG_DAYS, CHAT_RETENTION_MONTHS } = require('../config/rules');

// 6. Daily. Approved drivers whose re-verification date is before today become suspended (FR01 exception 2). Also returns the drivers due a
//    reminder: those whose date is exactly 30 or exactly 7 days from today (the job runs once a day, so each driver is reminded once at each
//    point). For each driver suspended, in the same transaction, a ride in progress may finish, and every ride that has not started is
//    cancelled with the reason driver_suspended: the passengers get their deposit back in full, no compensation is paid, and it does not count
//    as a late cancellation (services/suspension.js). `notifications` lists the passengers to tell.
//    `affected` counts suspensions only; the reminder list is read-only and is the same if the job runs again.
async function reverificationSweep(pool, now) {
  const today = utcDate(now);
  const reminders = [];
  for (const days of REVERIFY_REMINDER_DAYS) {
    for (const d of await driverRepo.listReverifyingOn(pool, utcDate(addDays(now, days)))) reminders.push({ driverId: d.user_id, daysLeft: days, reverificationDate: d.reverification_date, phone: d.phone, deviceToken: d.device_token });
  }
  const overdue = (await driverRepo.listDueForReverification(pool, utcDate(addDays(now, -1)))).map(d => d.user_id); // date <= yesterday, i.e. before today
  const { done, failed } = await eachInTransaction(pool, overdue, async (conn, driverId) => {
    // re-check inside the transaction: only a still-approved, still-overdue driver is suspended
    const [rows] = await conn.query("SELECT user_id FROM driver_profile WHERE user_id = ? AND driver_status = 'approved' AND reverification_date < ? FOR UPDATE", [driverId, today]);
    if (!rows.length) return null;
    await driverRepo.setDriverStatus(conn, driverId, 'suspended');
    const upcoming = await cancelUpcomingRidesOfDriver(conn, driverId, now);
    return { driverId, cancelledRides: upcoming.rides, notifications: upcoming.notifications };
  });
  const suspended = done.filter(Boolean);
  return {
    affected: suspended.length, suspendedDriverIds: suspended.map(d => d.driverId), reminders,
    cancelledRides: suspended.flatMap(d => d.cancelledRides.map(r => ({ driverId: d.driverId, ...r }))),
    notifications: suspended.flatMap(d => d.notifications), failed,
  };
}

// 7. A driver with 3 or more late cancellations in the last 30 days (FR18; a ride that expired under accepted passengers counts, FR16 exception 1) gets one system_review ticket for Support, unless they already have an
//    open one of this kind. (A flag ticket has no ride; the system_review tickets that belong to a ride are a different thing.)
// The per-driver step of the flag, also called straight after a late cancellation by the driver (F36). Run inside withTransaction.
// Returns { driverId, ticketId, count } when a ticket was created, otherwise null (fewer than 3, or an open flag ticket exists already).
async function flagDriverIfNeeded(conn, driverId, now) {
  const since = addDays(now, -LATE_CANCEL_FLAG_DAYS);
  const late = await bookingRepo.lateCancellationsByDriver(conn, driverId, since);
  if (late.count < LATE_CANCEL_FLAG_COUNT) return null;
  const [open] = await conn.query(
    "SELECT id FROM support_ticket WHERE user_id = ? AND category = 'system_review' AND ride_id IS NULL AND status IN ('open','on_hold','escalated') LIMIT 1 FOR UPDATE", [driverId]);
  if (open.length) return null;
  const parts = [late.rideIds.length && `rides ${late.rideIds.join(', ')}`, late.bookingIds.length && `bookings ${late.bookingIds.join(', ')}`, late.expiredRideIds.length && `expired rides ${late.expiredRideIds.join(', ')}`].filter(Boolean).join('; ');
  const ticketId = await ticketRepo.create(conn, {
    userId: driverId, category: 'system_review', priority: 'normal', now,
    description: `LATE_CANCELLATIONS driver ${driverId}: ${late.count} late cancellations in the last ${LATE_CANCEL_FLAG_DAYS} days since ${since.toISOString().slice(0, 10)} (${parts})` });
  return { driverId, ticketId, count: late.count };
}

async function flagLateCancellers(pool, now) {
  const since = addDays(now, -LATE_CANCEL_FLAG_DAYS);
  const candidates = await withTransaction(pool, conn => bookingRepo.driversWithDriverCancellationsSince(conn, since));
  const { done, failed } = await eachInTransaction(pool, candidates, (conn, driverId) => flagDriverIfNeeded(conn, driverId, now));
  const flagged = done.filter(Boolean);
  return { affected: flagged.length, flagged, failed };
}

// 8. Daily. Deletes chat messages older than one month.
async function purgeChat(pool, now) {
  const affected = await withTransaction(pool, conn => messageRepo.purgeOlderThan(conn, subtractMonths(now, CHAT_RETENTION_MONTHS)));
  return { affected };
}

// 9. Nightly (O3). Deletes OTP rows created more than 24 hours ago. Used codes are only expired during the day, so the resend limits still
//    count them until now.
async function purgeOtp(pool, now) {
  const affected = await withTransaction(pool, conn => otpRepo.purgeOlderThan(conn, new Date(now.getTime() - 24 * HOUR)));
  return { affected };
}

module.exports = { reverificationSweep, flagLateCancellers, flagDriverIfNeeded, purgeChat, purgeOtp };
