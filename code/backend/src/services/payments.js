// Payment flows that combine several repositories in one transaction (FR09, FR17, FR22, UC-05/06/08/09).
// Run each function inside withTransaction. Lock order: ride -> booking -> user (see db/bookingRepo.js).
const paymentRepo = require('../db/paymentRepo');
const ticketRepo = require('../db/ticketRepo');
const walletRepo = require('../db/walletRepo');
const { toCents } = require('../db/money');

// Charges a completed wallet booking's fare. On success the passenger and driver are settled, the hold is released and the booking
// becomes paid. If the passenger cannot pay it stays unpaid, with the hold, and nothing else changes (UC-05 5a.1). Returns true or false.
async function settleWalletFare(conn, { bookingId, passengerId, driverId, fareCents, now }) {
  const charged = await walletRepo.chargeFare(conn, { passengerId, driverId, bookingId, fareCents, now });
  if (!charged) return false;
  await paymentRepo.markWalletPaid(conn, bookingId);
  return true;
}

// A passenger whose wallet could not cover the fare tops up and pays later (or Support asks for it). Returns { paid } or null if the
// booking is not a completed, unpaid wallet booking.
async function payWalletBooking(conn, { bookingId, now }) {
  const [rows] = await conn.query(
    `SELECT b.passenger_id, b.fare, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE b.id = ? AND b.status = 'completed' AND b.payment_method = 'wallet' AND b.payment_status = 'unpaid' FOR UPDATE OF b`, [bookingId]);
  if (!rows.length) return null;
  const paid = await settleWalletFare(conn, { bookingId, passengerId: rows[0].passenger_id, driverId: rows[0].driver_id, fareCents: toCents(rows[0].fare), now });
  return { paid };
}

// The passenger confirmed cash and the driver did not: dispute it and open a cash_dispute ticket in the same transaction. The deposit
// stays held until Support decides (D11). Returns { disputed, ticketId } (disputed false when the booking is not in that state).
async function disputeCash(conn, { bookingId, now }) {
  const [rows] = await conn.query('SELECT passenger_id, ride_id FROM booking WHERE id = ? FOR UPDATE', [bookingId]);
  if (!rows.length) return { disputed: false, ticketId: null };
  if ((await paymentRepo.markDisputed(conn, bookingId)) !== 1) return { disputed: false, ticketId: null };
  const ticketId = await ticketRepo.create(conn, {
    userId: rows[0].passenger_id, rideId: rows[0].ride_id, bookingId, category: 'cash_dispute',
    description: 'The passenger confirmed the cash payment but the driver did not. The 1.00 deposit stays held until Support decides.', now });
  return { disputed: true, ticketId };
}

// Default: 24 hours unpaid, or Support decides. The booking becomes defaulted, the deposit is forfeited to the driver and the passenger
// is charged the fare minus the deposit (the driver is paid that later, from the passenger's next top-up). Returns { debtCents },
// or null when the booking is not completed and unpaid or disputed.
async function defaultBooking(conn, { bookingId, now }) {
  const [rows] = await conn.query(
    `SELECT b.passenger_id, b.fare, r.driver_id FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE b.id = ? AND b.status = 'completed' AND b.payment_status IN ('unpaid','disputed') FOR UPDATE OF b`, [bookingId]);
  if (!rows.length) return null;
  if ((await paymentRepo.markDefaulted(conn, bookingId)) !== 1) return null;
  const debtCents = await walletRepo.recordDefault(conn, { passengerId: rows[0].passenger_id, driverId: rows[0].driver_id, bookingId, fareCents: toCents(rows[0].fare), now });
  return { debtCents };
}

module.exports = { settleWalletFare, payWalletBooking, disputeCash, defaultBooking };
