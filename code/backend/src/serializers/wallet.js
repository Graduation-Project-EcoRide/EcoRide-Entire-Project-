// Wallet and ledger rows as the apps see them. Money is a string with 2 decimals; amounts are signed (+ credit, - debit).
const { iso, money } = require('../lib/serialize');

const toTransaction = t => ({
  id: t.id,
  type: t.type,
  amount: money(t.amount),
  status: t.status,
  rideId: t.ride_id,
  bookingId: t.booking_id,
  cliqReference: t.cliq_reference,
  note: t.note,
  createdAt: iso(t.created_at),
});

module.exports = { toTransaction };
