// Jobs about unpaid bookings (FR17, FR22, UC-08). Each is `async (pool, now)` and safe to run again. One transaction per booking.
const { withTransaction } = require('../db/tx');
const paymentRepo = require('../db/paymentRepo');
const { defaultBooking, payWalletBooking } = require('../services/payments');
const { eachInTransaction, HOUR } = require('./util');
const { UNPAID_DEFAULT_HOURS, CASH_AUTO_PAID_HOURS } = require('../config/rules');

// 4. A completed booking still unpaid 24 hours after completion defaults: the deposit goes to the driver and the passenger is charged the
//    fare minus the deposit (the driver is paid that from the passenger's next top-up). Before a WALLET booking is defaulted the job tries to
//    collect the fare once (the passenger may have topped up since); it defaults only if that payment fails. Disputed bookings are never touched:
//    Support decides those. A cash booking whose passenger confirmed is left to autoPaidCash.
//    `affected` counts defaults; `paidBookingIds` are wallet bookings that were collected instead.
async function defaultUnpaid(pool, now) {
  const cutoff = new Date(now.getTime() - UNPAID_DEFAULT_HOURS * HOUR);
  const ids = await withTransaction(pool, conn => paymentRepo.listUnpaidDue(conn, cutoff));
  const { done, failed } = await eachInTransaction(pool, ids, async (conn, bookingId) => {
    const [[b]] = await conn.query('SELECT payment_method FROM booking WHERE id = ?', [bookingId]);
    if (b && b.payment_method === 'wallet') {
      const attempt = await payWalletBooking(conn, { bookingId, now });
      if (attempt && attempt.paid) return { bookingId, paid: true };
    }
    const res = await defaultBooking(conn, { bookingId, now });
    return res ? { bookingId, debtCents: res.debtCents } : null;
  });
  const handled = done.filter(Boolean);
  const defaulted = handled.filter(d => !d.paid), paid = handled.filter(d => d.paid);
  return {
    affected: defaulted.length, bookingIds: defaulted.map(d => d.bookingId), paidBookingIds: paid.map(d => d.bookingId),
    totalDebtCents: defaulted.reduce((sum, d) => sum + d.debtCents, 0), failed,
  };
}

// 5. The passenger confirmed the cash 24 hours ago and the driver never answered: paid, deposit released.
async function autoPaidCash(pool, now) {
  const cutoff = new Date(now.getTime() - CASH_AUTO_PAID_HOURS * HOUR);
  const ids = await withTransaction(pool, conn => paymentRepo.listCashAutoPaidDue(conn, cutoff));
  const { done, failed } = await eachInTransaction(pool, ids, async (conn, bookingId) => ((await paymentRepo.markPaid(conn, bookingId)) === 1 ? bookingId : null));
  const paid = done.filter(id => id !== null);
  return { affected: paid.length, bookingIds: paid, failed };
}

module.exports = { defaultUnpaid, autoPaidCash };
