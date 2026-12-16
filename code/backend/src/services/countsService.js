// The live counters behind the admin dashboard badges (UC-11, F44): plain COUNT queries, no state. They are read on request
// (GET /admin/dashboard/counts) and pushed to every admin as the socket event `admin:counts` whenever a queue changes (notifications/notifier.js).
const { TOPUP_TARGET_HOURS } = require('../config/rules');

const MIN = 60 * 1000;
const WORKING = "('open','on_hold','escalated')";

// now: a Date. Returns { pendingVerificationItems, pendingTopups, overdueTopups, pendingWithdrawals, openTickets, openSos, openDisputes }.
//  - pendingVerificationItems: drivers with at least one pending document (one driver is one item: an application, a renewal or a vehicle change)
//  - overdueTopups: pending top-ups past the 4-hour target. Finance's queue marks a top-up overdue when its age in WHOLE minutes is above 240, so the
//    same moment is used here: submitted at least 241 minutes ago.
//  - openTickets: open, on hold or escalated; openSos and openDisputes (cash and no-show disputes) are counted among them
async function counts(conn, now) {
  const overdueBefore = new Date(now.getTime() - (TOPUP_TARGET_HOURS * 60 + 1) * MIN);
  const [[r]] = await conn.query(
    `SELECT
       (SELECT COUNT(DISTINCT driver_id) FROM driver_document WHERE status = 'pending') AS verification,
       (SELECT COUNT(*) FROM wallet_transaction WHERE type = 'topup' AND status = 'pending') AS topups,
       (SELECT COUNT(*) FROM wallet_transaction WHERE type = 'topup' AND status = 'pending' AND created_at <= ?) AS overdue,
       (SELECT COUNT(*) FROM wallet_transaction WHERE type = 'withdrawal' AND status = 'pending') AS withdrawals,
       (SELECT COUNT(*) FROM support_ticket WHERE status IN ${WORKING}) AS tickets,
       (SELECT COUNT(*) FROM support_ticket WHERE status IN ${WORKING} AND category = 'sos') AS sos,
       (SELECT COUNT(*) FROM support_ticket WHERE status IN ${WORKING} AND category IN ('cash_dispute','no_show_dispute')) AS disputes`, [overdueBefore]);
  return {
    pendingVerificationItems: Number(r.verification), pendingTopups: Number(r.topups), overdueTopups: Number(r.overdue),
    pendingWithdrawals: Number(r.withdrawals), openTickets: Number(r.tickets), openSos: Number(r.sos), openDisputes: Number(r.disputes),
  };
}

module.exports = { counts };
