// What each scheduled job tells people (backend roadmap B26). A job only changes the database and returns what it did; this module turns that result into
// the notifier's items ({ to: 'user' | 'admins' | 'room', ... }). It may read the database for the ids a result does not carry (who the passengers are).
const { fromCents, toCents } = require('../db/money');
const bookingRepo = require('../db/bookingRepo');
const walletRepo = require('../db/walletRepo');
const EVENTS = require('../sockets/events');
const { dateOnly } = require('../lib/serialize');
const { dropOffNotifications } = require('../services/tripService');
const { paidNotifications } = require('../services/paymentService');

const D = walletRepo.DEPOSIT_CENTS;
const NONE = [];

const room = (userId, bookingId, status, paymentStatus = null) => ({ to: 'room', room: `user:${userId}`, event: EVENTS.BOOKING_UPDATED, payload: { bookingId, status, paymentStatus } });
const user = (userId, type, params) => ({ to: 'user', userId, type, params });
const many = async (pool, sql, ids) => (ids.length ? (await pool.query(sql, [ids]))[0] : []);
const byId = rows => Object.fromEntries(rows.map(r => [r.id, r]));

// Booking requests that waited 12 hours, or whose ride leaves within 30 minutes: the passenger is told.
async function expireRequests(pool, result) {
  const rows = await many(pool, 'SELECT id, passenger_id, ride_id FROM booking WHERE id IN (?)', result.bookingIds);
  return rows.flatMap(b => [user(b.passenger_id, 'BOOKING_EXPIRED', { bookingId: b.id, rideId: b.ride_id }), room(b.passenger_id, b.id, 'expired')]);
}

// A ride nobody started: the accepted passengers got the deposit back plus the 1.00 compensation, the pending ones only their hold; the driver is told.
async function expireRides(pool, result) {
  const all = result.rides.flatMap(r => [...r.compensatedBookingIds, ...r.cancelledPendingIds]);
  const passengers = byId(await many(pool, 'SELECT id, passenger_id FROM booking WHERE id IN (?)', all));
  const drivers = byId(await many(pool, 'SELECT id, driver_id FROM ride WHERE id IN (?)', result.rides.map(r => r.rideId)));
  const out = [];
  for (const r of result.rides) {
    for (const [ids, compensation] of [[r.compensatedBookingIds, '1.00'], [r.cancelledPendingIds, '0.00']]) {
      for (const id of ids) out.push(user(passengers[id].passenger_id, 'RIDE_EXPIRED', { bookingId: id, rideId: r.rideId, compensation }), room(passengers[id].passenger_id, id, 'cancelled'));
    }
    out.push(user(drivers[r.rideId].driver_id, 'RIDE_EXPIRED_DRIVER', { rideId: r.rideId }));
  }
  return out;
}

// A ride nobody ended: the driver is told, every rider gets the same drop-off messages as when the driver ends the ride, and passengers who never
// boarded are told their deposit is back.
async function autoEndRides(pool, result) {
  const fareIds = result.rides.flatMap(r => r.fares.map(f => f.bookingId));
  const who = byId(await many(pool, 'SELECT id, passenger_id, payment_method FROM booking WHERE id IN (?)', fareIds));
  const rides = byId(await many(pool, 'SELECT id, status, seats_available FROM ride WHERE id IN (?)', result.rides.map(r => r.rideId)));
  const out = [];
  for (const r of result.rides) {
    out.push(user(r.driverId, 'RIDE_AUTO_ENDED', { rideId: r.rideId }));
    for (const f of r.fares) {
      out.push(...dropOffNotifications({ bookingId: f.bookingId, rideId: r.rideId, passengerId: who[f.bookingId].passenger_id, driverId: r.driverId, method: who[f.bookingId].payment_method, fareCents: f.fareCents, paid: f.paid }));
    }
    for (const c of r.cancelledNotBoarded) out.push(user(c.passengerId, 'BOOKING_CANCELLED_NOT_BOARDED', { bookingId: c.bookingId, rideId: r.rideId }), room(c.passengerId, c.bookingId, 'cancelled'));
    const payload = { rideId: r.rideId, status: rides[r.rideId].status, seatsAvailable: rides[r.rideId].seats_available };
    out.push({ to: 'room', room: `ride:${r.rideId}`, event: EVENTS.RIDE_UPDATED, payload }, { to: 'room', room: `user:${r.driverId}`, event: EVENTS.RIDE_UPDATED, payload });
  }
  return out;
}

// Reminders (read-only job): the driver and the accepted passengers of a ride, or only the driver for the end prompt.
function rideReminders(result) {
  const out = [];
  for (const r of result.reminders) {
    const people = r.type === 'END_RIDE_PROMPT' ? [r.driverId] : [r.driverId, ...r.passengerIds];
    for (const id of people) out.push(user(id, r.type, { rideId: r.rideId }));
  }
  return out;
}

// A booking unpaid for 24 hours defaulted: the passenger is told what is owed, the driver that the deposit arrived. A wallet fare that was collected at the
// last moment instead is a normal payment.
async function defaultUnpaid(pool, result) {
  const rows = await many(pool, 'SELECT b.id, b.passenger_id, b.fare, b.ride_id, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id IN (?)', result.bookingIds);
  const out = rows.flatMap(b => {
    const debt = Math.max(toCents(String(b.fare)) - D, 0); // as walletRepo.recordDefault: the deposit goes to the driver, the rest is owed
    return [
      user(b.passenger_id, 'BOOKING_DEFAULTED', { bookingId: b.id, debt: fromCents(debt) }), user(b.driver_id, 'DEPOSIT_RECEIVED', { bookingId: b.id }),
      room(b.passenger_id, b.id, 'completed', 'defaulted'),
    ];
  });
  return [...out, ...(await paidNotificationsFor(pool, result.paidBookingIds))];
}

async function paidNotificationsFor(pool, bookingIds) {
  const out = [];
  for (const id of bookingIds) out.push(...paidNotifications(await bookingRepo.findWithRide(pool, id)));
  return out;
}

// The driver's licences: a reminder at 30 and at 7 days; the role is suspended when the date has passed (Verification is told a renewal is expected);
// the passengers of the rides that were cancelled because of it are told.
function reverificationSweep(result) {
  const out = [];
  for (const r of result.reminders) out.push(user(r.driverId, 'REVERIFY_REMINDER', { days: r.daysLeft, date: dateOnly(r.reverificationDate) }));
  for (const id of result.suspendedDriverIds) {
    out.push(user(id, 'DRIVER_ROLE_SUSPENDED', {}), { to: 'admins', roles: ['verification'], event: EVENTS.ADMIN_VERIFICATION_ITEM, payload: { driverId: id, kind: 'renewal' } });
  }
  for (const n of result.notifications) out.push(user(n.userId, n.type, { bookingId: n.bookingId, rideId: n.rideId }), room(n.userId, n.bookingId, 'cancelled'));
  return out;
}

// name: the job's name; result: what the job returned; pool: to read the ids a result does not carry. Returns the notifier's items.
async function toNotifications(name, result, pool) {
  switch (name) {
    case 'expireRequests': return expireRequests(pool, result);
    case 'expireRides': return expireRides(pool, result);
    case 'autoEndRides': return autoEndRides(pool, result);
    case 'rideReminders': return rideReminders(result);
    case 'defaultUnpaid': return defaultUnpaid(pool, result);
    case 'autoPaidCash': return paidNotificationsFor(pool, result.bookingIds);
    case 'flagLateCancellers': return result.flagged.map(f => ({ to: 'admins', roles: ['support'], event: EVENTS.ADMIN_FLAG, payload: { driverId: f.driverId, ticketId: f.ticketId } }));
    case 'reverificationSweep': return reverificationSweep(result);
    case 'purgeChat': case 'purgeOtp': return NONE;
    default: throw new RangeError(`Unknown job: ${name}`);
  }
}

module.exports = { toNotifications };
