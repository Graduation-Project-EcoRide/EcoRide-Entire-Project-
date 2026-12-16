-- Consistency checks for EcoRide. Run: npm run db:checks -- [ecoride|ecoride_test]
-- Each query returns rows ONLY when something is wrong. scripts/run-checks.js
-- splits this file on the "-- check: <name>" lines and runs one query per check.

-- check: ledger_matches_balance
-- user.wallet_balance must equal the sum of that user's completed transactions.
SELECT u.id AS user_id, u.wallet_balance, COALESCE(SUM(t.amount), 0) AS ledger_sum
FROM `user` u
LEFT JOIN wallet_transaction t ON t.user_id = u.id AND t.status = 'completed'
GROUP BY u.id, u.wallet_balance
HAVING u.wallet_balance <> COALESCE(SUM(t.amount), 0);

-- check: holds_match
-- held_balance = 1.00 per live booking (pending, accepted, on_board) or per completed
-- booking whose cash is unpaid or disputed, plus the pending withdrawals (absolute amount).
SELECT x.user_id, x.held_balance, x.expected_hold
FROM (
  SELECT u.id AS user_id, u.held_balance,
    (SELECT COUNT(*) FROM booking b
      WHERE b.passenger_id = u.id
        AND (b.status IN ('pending','accepted','on_board')
             OR (b.status = 'completed' AND b.payment_status IN ('unpaid','disputed')))) * 1.00
    + (SELECT COALESCE(SUM(ABS(t.amount)), 0) FROM wallet_transaction t
        WHERE t.user_id = u.id AND t.type = 'withdrawal' AND t.status = 'pending') AS expected_hold
  FROM `user` u
) x
WHERE x.held_balance <> x.expected_hold;

-- check: seats_match
-- seats_available = seats_total - bookings that hold a seat (accepted, on_board, completed, no_show).
SELECT r.id AS ride_id, r.status, r.seats_total, r.seats_available, COUNT(b.id) AS seats_taken
FROM ride r
LEFT JOIN booking b ON b.ride_id = r.id AND b.status IN ('accepted','on_board','completed','no_show')
WHERE r.status NOT IN ('cancelled','expired')
GROUP BY r.id, r.status, r.seats_total, r.seats_available
HAVING r.seats_available <> r.seats_total - COUNT(b.id);

-- check: ride_status_matches_seats
SELECT id AS ride_id, status, seats_available
FROM ride
WHERE (status = 'full' AND seats_available > 0)
   OR (status = 'available' AND seats_available = 0);

-- check: commission_charged
-- A completed ride with at least one completed booking must have a commission row.
SELECT r.id AS ride_id
FROM ride r
WHERE r.status = 'completed'
  AND EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = r.id AND b.status = 'completed')
  AND NOT EXISTS (SELECT 1 FROM wallet_transaction t WHERE t.ride_id = r.id AND t.type = 'commission');

-- check: pending_vehicle_plate_free
-- A pending vehicle change must not use another driver's plate number.
SELECT d.user_id, o.user_id AS other_driver_id, o.plate_number
FROM driver_profile d
JOIN driver_profile o
  ON o.user_id <> d.user_id
 AND o.plate_number = CONVERT(JSON_UNQUOTE(JSON_EXTRACT(d.pending_vehicle, '$.plate_number')) USING utf8mb4) COLLATE utf8mb4_0900_ai_ci
WHERE d.pending_vehicle IS NOT NULL;
