// What happens to a driver's rides when the driver is suspended or banned (FR01 exception 2, FR02, FR18).
// Run inside withTransaction. Lock order: ride -> booking -> user (see db/bookingRepo.js).
//
//  - A ride that is IN PROGRESS may finish: it is not touched.
//  - A ride that has not started (available or full) is cancelled with the reason `driver_suspended`. Every accepted passenger gets the
//    1.00 deposit back in full and every pending request is cancelled and released. No compensation is paid, and none of it counts as a
//    late cancellation (FR18): the ride and its bookings are cancelled_by 'system' (so reports and the audit trail do not show Support or
//    the driver doing something they did not do); lateCancellationsByDriver only counts cancellations made by the driver.
//  - The passengers must be told. This module returns the notifications to send; sending them (push, Socket.io) belongs to the API layer.
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const walletRepo = require('../db/walletRepo');

const REASON = 'driver_suspended';
const D = walletRepo.DEPOSIT_CENTS;

// Returns { rides: [{ rideId, bookingIds, passengerIds }], notifications: [{ type, userId, rideId, bookingId, depositRefundedCents }] }.
async function cancelUpcomingRidesOfDriver(conn, driverId, now, reason = REASON) {
  const [rides] = await conn.query("SELECT id FROM ride WHERE driver_id = ? AND status IN ('available','full') ORDER BY id FOR UPDATE", [driverId]); // ride locks first
  const cancelled = [], notifications = [];
  for (const { id: rideId } of rides) {
    if ((await rideRepo.cancel(conn, rideId, 'system', reason, now)) !== 1) continue;
    const [bookings] = await conn.query("SELECT id, passenger_id, status FROM booking WHERE ride_id = ? AND status IN ('accepted','pending') ORDER BY id FOR UPDATE", [rideId]);
    const bookingIds = [], passengerIds = [];
    for (const b of bookings) {
      let changed;
      if (b.status === 'accepted') {
        changed = (await bookingRepo.cancelAccepted(conn, b.id, 'system', reason, now)) === 1;
        if (changed) await walletRepo.release(conn, b.passenger_id, D); // the deposit comes back in full; no compensation
      } else {
        changed = (await bookingRepo.cancelPending(conn, b.id, 'system', reason, now)) === 1; // releases the hold itself
      }
      if (!changed) continue;
      bookingIds.push(b.id);
      passengerIds.push(b.passenger_id);
      notifications.push({ type: 'RIDE_CANCELLED_DRIVER_SUSPENDED', userId: b.passenger_id, rideId, bookingId: b.id, depositRefundedCents: D });
    }
    cancelled.push({ rideId, bookingIds, passengerIds });
  }
  return { rides: cancelled, notifications };
}

module.exports = { cancelUpcomingRidesOfDriver, REASON };
