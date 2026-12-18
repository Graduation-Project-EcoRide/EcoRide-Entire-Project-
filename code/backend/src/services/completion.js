// Ending a ride and dropping riders off (FR16, FR21, FR17, FR09, O5). Each function runs in the caller's transaction
// (withTransaction) and locks in the order ride -> booking -> user, as db/bookingRepo.js explains.
const { computeFares } = require('./fare');
const { settleWalletFare } = require('./payments');
const rideRepo = require('../db/rideRepo');
const bookingRepo = require('../db/bookingRepo');
const walletRepo = require('../db/walletRepo');
const ticketRepo = require('../db/ticketRepo');

class CompletionError extends Error {
  constructor(code, message) { super(message || code); this.name = 'CompletionError'; this.code = code; }
}

const present = v => v !== null && v !== undefined;

// What the support note says is missing for a rider charged by planned_km (O5).
function missingReadings(r) {
  const missing = [!present(r.kmAtPickup) && 'km_at_pickup', !present(r.kmAtDropoff) && 'km_at_dropoff'].filter(Boolean);
  return missing.join(' and ');
}
const fallbackLine = r => `GPS_FALLBACK booking ${r.bookingId}: ${missingReadings(r)} missing, charged by planned_km`;

const toRider = b => ({ bookingId: b.id, kmAtPickup: b.km_at_pickup, kmAtDropoff: b.km_at_dropoff, plannedKm: b.planned_km });

// Drop one rider off before the end of the ride (FR21 "an earlier drop-off"). Their fare uses the legs known so far: riders still on board
// are assumed to be riding up to this rider's drop-off point. The fare is capped like any other, the booking is completed with the
// fare and payment_status 'unpaid', and a wallet fare is charged straight away. Returns { fareCents, fallback, paid }, or null if the
// booking is not on board.
async function dropOffRider(conn, { bookingId, kmAtDropoff = null, now }) {
  const rideId = await bookingRepo.lockRideOf(conn, bookingId);
  if (rideId === null) return null;
  const [[ride]] = await conn.query('SELECT driver_id, status, rate_per_km, seats_total FROM ride WHERE id = ? FOR UPDATE', [rideId]); // a locking read: see lockRideOf
  if (ride.status !== 'in_progress') throw new CompletionError('NOT_IN_PROGRESS', `Ride ${rideId} is ${ride.status}`);
  const [bookings] = await conn.query(
    "SELECT id, passenger_id, status, planned_km, km_at_pickup, km_at_dropoff, payment_method FROM booking WHERE ride_id = ? AND status IN ('on_board','completed') ORDER BY id FOR UPDATE", [rideId]);
  const target = bookings.find(b => b.id === bookingId);
  if (!target || target.status !== 'on_board') return null;

  const riders = bookings.map(b => (b.status === 'completed' ? toRider(b) : { ...toRider(b), kmAtDropoff }));
  const mine = computeFares({ ratePerKm: ride.rate_per_km, seatsTotal: ride.seats_total, riders }).find(f => f.bookingId === bookingId);
  const dropped = await bookingRepo.markDroppedOff(conn, bookingId, { kmAtDropoff, fareCents: mine.fareCents, now });
  if (dropped !== 1) return null;
  let paid = false;
  if (target.payment_method === 'wallet') paid = await settleWalletFare(conn, { bookingId, passengerId: target.passenger_id, driverId: ride.driver_id, fareCents: mine.fareCents, now });
  if (mine.fallback) await ticketRepo.addSystemReviewNote(conn, { rideId, driverId: ride.driver_id, line: fallbackLine({ bookingId, kmAtPickup: target.km_at_pickup, kmAtDropoff }), now });
  return { fareCents: mine.fareCents, fallback: mine.fallback, paid };
}

// End a ride in progress, in one transaction (the caller's):
//  1. The distance: `actualKm` if given, else the GPS total already recorded, else the route length ST_Length(route) / 1000 rounded to
//     0.01 (O5), which is noted for Support.
//  2. Riders still on board are dropped off. A driver's End Ride gives them km_at_dropoff = the actual distance; a system end leaves
//     it NULL, so they are charged by planned_km (FR16 exception 2).
//  3. Fares are computed over ALL the ride's riders (those dropped off earlier too, because they shared legs), and only the riders still
//     on board are updated: completed, fare set, payment_status 'unpaid'.
//  4. Wallet fares are charged. A passenger who cannot pay stays unpaid with the hold; cash bookings wait for the confirmations.
//  5. The commission is charged once if at least one booking completed: the setting, at most 20% of the ride's fares (F56).
//  6. Any GPS fallback or route-length use is added to the ride's open system_review ticket (created if there is none).
//  7. The ride is ended.
// Returns the details. Throws CompletionError NOT_FOUND / NOT_IN_PROGRESS (nothing changed).
async function completeRide(conn, rideId, endedBy, actualKm, now) {
  if (endedBy !== 'driver' && endedBy !== 'system') throw new RangeError("endedBy must be 'driver' or 'system'");
  const [rides] = await conn.query(
    'SELECT driver_id, status, rate_per_km, seats_total, actual_km, ROUND(ST_Length(route) / 1000, 2) AS route_km FROM ride WHERE id = ? FOR UPDATE', [rideId]);
  if (!rides.length) throw new CompletionError('NOT_FOUND', `Ride ${rideId} does not exist`);
  const ride = rides[0];
  if (ride.status !== 'in_progress') throw new CompletionError('NOT_IN_PROGRESS', `Ride ${rideId} is ${ride.status}`);

  let km = present(actualKm) ? Number(actualKm) : present(ride.actual_km) ? Number(ride.actual_km) : null;
  const routeLengthUsed = km === null;
  if (routeLengthUsed) km = Number(ride.route_km);

  const [bookings] = await conn.query(
    "SELECT id, passenger_id, status, planned_km, km_at_pickup, km_at_dropoff, payment_method FROM booking WHERE ride_id = ? AND status IN ('on_board','completed') ORDER BY id FOR UPDATE", [rideId]);
  const dropoffFor = b => (endedBy === 'driver' ? Math.max(km, present(b.km_at_pickup) ? Number(b.km_at_pickup) : 0) : null);
  const riders = bookings.map(b => (b.status === 'completed' ? toRider(b) : { ...toRider(b), kmAtDropoff: dropoffFor(b) }));
  const fares = computeFares({ ratePerKm: ride.rate_per_km, seatsTotal: ride.seats_total, riders });

  const results = [], notes = [];
  for (const b of bookings.filter(x => x.status === 'on_board')) {
    const fare = fares.find(f => f.bookingId === b.id);
    const dropKm = dropoffFor(b);
    if ((await bookingRepo.markDroppedOff(conn, b.id, { kmAtDropoff: dropKm, fareCents: fare.fareCents, now })) !== 1) throw new CompletionError('CONFLICT', `Booking ${b.id} changed during completion`);
    let paid = false;
    if (b.payment_method === 'wallet') paid = await settleWalletFare(conn, { bookingId: b.id, passengerId: b.passenger_id, driverId: ride.driver_id, fareCents: fare.fareCents, now });
    results.push({ bookingId: b.id, fareCents: fare.fareCents, fallback: fare.fallback, paid });
    if (fare.fallback) notes.push(fallbackLine({ bookingId: b.id, kmAtPickup: b.km_at_pickup, kmAtDropoff: dropKm }));
  }

  // the fares of every rider of the ride (those dropped off earlier too): the commission is capped by what the ride earned (F56)
  const faresCents = fares.reduce((sum, f) => sum + f.fareCents, 0);
  const commissionCents = bookings.length > 0 ? await walletRepo.chargeCommission(conn, { driverId: ride.driver_id, rideId, faresCents, now }) : null;
  if (routeLengthUsed) notes.push(`ROUTE_LENGTH_USED ride ${rideId}: actual_km missing, route length ${km.toFixed(2)} km used`);
  let noteTicketId = null;
  for (const line of notes) noteTicketId = await ticketRepo.addSystemReviewNote(conn, { rideId, driverId: ride.driver_id, line, now });

  if ((await rideRepo.end(conn, rideId, endedBy, km.toFixed(2), now)) !== 1) throw new CompletionError('NOT_IN_PROGRESS', `Ride ${rideId} could not be ended`);
  const [leftover] = await conn.query("SELECT id FROM booking WHERE ride_id = ? AND status = 'accepted' ORDER BY id", [rideId]);
  return { rideId, actualKm: km, routeLengthUsed, fares: results, commissionCents, noteTicketId, leftoverAcceptedIds: leftover.map(b => b.id) };
}

module.exports = { completeRide, dropOffRider, CompletionError };
