// Jobs about booking requests and rides that were never used (FR08, FR16 exception 1). Each is `async (pool, now)` and safe to run again.
const { withTransaction } = require('../db/tx');
const bookingRepo = require('../db/bookingRepo');
const rideRepo = require('../db/rideRepo');
const walletRepo = require('../db/walletRepo');
const { eachInTransaction } = require('./util');

// 1. Pending requests that waited 12 hours, or whose ride leaves within 30 minutes, expire; their deposit holds are released.
async function expireRequests(pool, now) {
  const ids = await withTransaction(pool, conn => bookingRepo.expirePending(conn, now));
  return { affected: ids.length, bookingIds: ids };
}

// 2. Rides that were never started and are more than 30 minutes past departure become expired. In the same transaction, per ride:
//    every accepted booking is cancelled by the system (RIDE_EXPIRED), its deposit goes back to the passenger, and the driver pays the
//    passenger the 1.00 compensation (FR16 exception 1); every pending request is cancelled and its hold released.
async function expireRides(pool, now) {
  const due = await withTransaction(pool, conn => rideRepo.listUnstartedDue(conn, now));
  const { done, failed } = await eachInTransaction(pool, due, async (conn, rideId) => {
    await conn.query('SELECT id FROM ride WHERE id = ? FOR UPDATE', [rideId]); // lock order: ride first
    if ((await rideRepo.expireOne(conn, rideId, now)) !== 1) return null; // someone else got there first
    const [[ride]] = await conn.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
    const [bookings] = await conn.query("SELECT id, passenger_id, status FROM booking WHERE ride_id = ? AND status IN ('accepted','pending') ORDER BY id FOR UPDATE", [rideId]);
    const compensated = [], cancelled = [];
    for (const b of bookings) {
      if (b.status === 'accepted') {
        if ((await bookingRepo.cancelAccepted(conn, b.id, 'system', 'RIDE_EXPIRED', now)) === 1) {
          // payCompensation also releases the passenger's deposit hold, so the deposit is refunded exactly once
          await walletRepo.payCompensation(conn, { driverId: ride.driver_id, passengerId: b.passenger_id, bookingId: b.id, now });
          compensated.push(b.id);
        }
      } else if ((await bookingRepo.cancelPending(conn, b.id, 'system', 'RIDE_EXPIRED', now)) === 1) cancelled.push(b.id);
    }
    return { rideId, compensatedBookingIds: compensated, cancelledPendingIds: cancelled };
  });
  const rides = done.filter(Boolean);
  return { affected: rides.length, rideIds: rides.map(r => r.rideId), rides, failed };
}

module.exports = { expireRequests, expireRides };
