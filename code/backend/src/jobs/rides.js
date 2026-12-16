// Jobs about rides in progress and ride reminders (FR16, FR15, UC-14). Each is `async (pool, now)` and safe to run again.
const { withTransaction } = require('../db/tx');
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const walletRepo = require('../db/walletRepo');
const ticketRepo = require('../db/ticketRepo');
const { completeRide, CompletionError } = require('../services/completion');
const { eachInTransaction, MIN } = require('./util');
const { RIDE_REMINDER_MIN } = require('../config/rules');

// 3. A ride in progress more than est_duration_min + 120 minutes past departure that nobody ended is ended by the system: riders still
//    on board are charged by planned_km (FR16 exception 2), and the ride's open system_review ticket gets an AUTO_ENDED line (the ticket is
//    created for the driver if none is open). Accepted passengers who never boarded are cancelled by the system and their deposit is released
//    (F26, as when the driver ends the ride). One transaction per ride.
async function autoEndRides(pool, now) {
  const due = await withTransaction(pool, conn => rideRepo.listAutoEndDue(conn, now));
  const { done, failed } = await eachInTransaction(pool, due, async (conn, rideId) => {
    let result;
    try { result = await completeRide(conn, rideId, 'system', null, now); }
    catch (err) { if (err instanceof CompletionError && err.code === 'NOT_IN_PROGRESS') return null; throw err; } // ended meanwhile
    const [[ride]] = await conn.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
    const ticketId = await ticketRepo.addSystemReviewNote(conn, {
      rideId, driverId: ride.driver_id, line: `AUTO_ENDED ride ${rideId}: the driver did not end the ride, so the system ended it`, now });
    const cancelledNotBoarded = [];
    for (const id of result.leftoverAcceptedIds) {
      const [[b]] = await conn.query('SELECT passenger_id FROM booking WHERE id = ?', [id]);
      if ((await bookingRepo.cancelAcceptedOnEndedRide(conn, id, now)) === 1) {
        await walletRepo.release(conn, b.passenger_id, walletRepo.DEPOSIT_CENTS);
        cancelledNotBoarded.push({ bookingId: id, passengerId: b.passenger_id });
      }
    }
    return { rideId, driverId: ride.driver_id, ticketId, fares: result.fares, cancelledNotBoarded };
  });
  const rides = done.filter(Boolean);
  return { affected: rides.length, rideIds: rides.map(r => r.rideId), rides, failed };
}

// 10. Read-only. The reminders due in [now, now + 1 minute), for a job that runs every minute:
//   DEPARTURE_SOON  15 minutes before departure: the driver and the accepted passengers of an available or full ride
//   DEPARTURE_NOW   at departure: the same people
//   END_RIDE_PROMPT 30 minutes after the estimated arrival of a ride still in progress: the driver
// Returns { affected: 0, reminders: [{ type, rideId, driverId, passengerIds }] }.
async function rideReminders(pool, now) {
  const to = new Date(now.getTime() + MIN);
  const offset = RIDE_REMINDER_MIN * MIN;
  const soon = await rideRepo.listDepartingBetween(pool, new Date(now.getTime() + offset), new Date(to.getTime() + offset));
  const nowDeparting = await rideRepo.listDepartingBetween(pool, now, to);
  const prompts = await rideRepo.listEndPromptBetween(pool, now, to);
  const reminders = [
    ...soon.map(r => ({ type: 'DEPARTURE_SOON', rideId: r.id, driverId: r.driverId, passengerIds: r.passengerIds })),
    ...nowDeparting.map(r => ({ type: 'DEPARTURE_NOW', rideId: r.id, driverId: r.driverId, passengerIds: r.passengerIds })),
    ...prompts.map(r => ({ type: 'END_RIDE_PROMPT', rideId: r.id, driverId: r.driverId, passengerIds: [] })),
  ];
  return { affected: 0, reminders };
}

module.exports = { autoEndRides, rideReminders };
