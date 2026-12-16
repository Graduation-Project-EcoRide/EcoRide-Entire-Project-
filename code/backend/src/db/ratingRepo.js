// Rating summaries (FR19). Ratings live on the booking row and cannot be edited; only completed bookings can carry one.

const round2 = v => (v === null ? null : Math.round(Number(v) * 100) / 100);

// As a driver: rating_for_driver over completed bookings on rides the user drove.
// As a passenger: rating_for_passenger over the user's own completed bookings.
// average is null when there are no ratings yet.
async function ratingSummary(conn, userId) {
  const [[asDriver]] = await conn.query(
    `SELECT AVG(b.rating_for_driver) AS average, COUNT(b.rating_for_driver) AS count
     FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE r.driver_id = ? AND b.status = 'completed' AND b.rating_for_driver IS NOT NULL`, [userId]);
  const [[asPassenger]] = await conn.query(
    `SELECT AVG(rating_for_passenger) AS average, COUNT(rating_for_passenger) AS count
     FROM booking WHERE passenger_id = ? AND status = 'completed' AND rating_for_passenger IS NOT NULL`, [userId]);
  return {
    asDriver: { average: round2(asDriver.average), count: Number(asDriver.count) },
    asPassenger: { average: round2(asPassenger.average), count: Number(asPassenger.count) },
  };
}

// The rating of several drivers in one query (search results, booking lists): { [driverId]: { average, count } }.
// A driver without ratings gets { average: null, count: 0 }.
async function driverSummaries(conn, driverIds) {
  const ids = [...new Set(driverIds)];
  const out = Object.fromEntries(ids.map(id => [id, { average: null, count: 0 }]));
  if (!ids.length) return out;
  const [rows] = await conn.query(
    `SELECT r.driver_id, AVG(b.rating_for_driver) AS average, COUNT(b.rating_for_driver) AS count
     FROM booking b JOIN ride r ON r.id = b.ride_id
     WHERE r.driver_id IN (${ids.map(() => '?').join(', ')}) AND b.status = 'completed' AND b.rating_for_driver IS NOT NULL
     GROUP BY r.driver_id`, ids);
  for (const row of rows) out[row.driver_id] = { average: round2(row.average), count: Number(row.count) };
  return out;
}

// The rating of several people AS PASSENGERS in one query (the driver's list of requests): { [userId]: { average, count } }.
async function passengerSummaries(conn, userIds) {
  const ids = [...new Set(userIds)];
  const out = Object.fromEntries(ids.map(id => [id, { average: null, count: 0 }]));
  if (!ids.length) return out;
  const [rows] = await conn.query(
    `SELECT passenger_id, AVG(rating_for_passenger) AS average, COUNT(rating_for_passenger) AS count
     FROM booking WHERE passenger_id IN (${ids.map(() => '?').join(', ')}) AND status = 'completed' AND rating_for_passenger IS NOT NULL
     GROUP BY passenger_id`, ids);
  for (const row of rows) out[row.passenger_id] = { average: round2(row.average), count: Number(row.count) };
  return out;
}

// Trips the user may still rate (FR19, F11): completed AND paid, and not rated yet by this user. As a passenger the other person is the
// driver; as a driver it is the passenger. Newest first. [{ bookingId, role, otherUser: { id, fullName, photoPath }, completedAt }]
async function pendingForUser(conn, userId, { limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 101);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await conn.query(
    `(SELECT b.id AS booking_id, 'passenger' AS role, u.id AS other_id, u.full_name, u.photo_path, b.completed_at
        FROM booking b JOIN ride r ON r.id = b.ride_id JOIN \`user\` u ON u.id = r.driver_id
        WHERE b.passenger_id = ? AND b.status = 'completed' AND b.payment_status = 'paid' AND b.rating_for_driver IS NULL)
     UNION ALL
     (SELECT b.id, 'driver', u.id, u.full_name, u.photo_path, b.completed_at
        FROM booking b JOIN ride r ON r.id = b.ride_id JOIN \`user\` u ON u.id = b.passenger_id
        WHERE r.driver_id = ? AND b.status = 'completed' AND b.payment_status = 'paid' AND b.rating_for_passenger IS NULL)
     ORDER BY completed_at DESC, booking_id DESC LIMIT ? OFFSET ?`, [userId, userId, lim, off]);
  return rows.map(r => ({ bookingId: r.booking_id, role: r.role, otherUser: { id: r.other_id, fullName: r.full_name, photoPath: r.photo_path }, completedAt: r.completed_at }));
}

const REVIEW_MAX = 500;
function check(rating, review) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new RangeError('rating must be a whole number from 1 to 5');
  if (review !== undefined && review !== null && (typeof review !== 'string' || Array.from(review).length > REVIEW_MAX)) throw new RangeError(`review can be at most ${REVIEW_MAX} characters`);
}

// The passenger rates the driver (UC-09). Only a completed, PAID booking, and only once: ratings cannot be edited.
// Returns affectedRows (0 = not rated: not completed, not paid yet, or already rated).
async function rateDriver(conn, bookingId, rating, review = null) {
  check(rating, review);
  const [r] = await conn.query(
    "UPDATE booking SET rating_for_driver = ?, review_for_driver = ? WHERE id = ? AND status = 'completed' AND payment_status = 'paid' AND rating_for_driver IS NULL", [rating, review, bookingId]);
  return r.affectedRows;
}

// The driver rates the passenger. Same rules.
async function ratePassenger(conn, bookingId, rating, review = null) {
  check(rating, review);
  const [r] = await conn.query(
    "UPDATE booking SET rating_for_passenger = ?, review_for_passenger = ? WHERE id = ? AND status = 'completed' AND payment_status = 'paid' AND rating_for_passenger IS NULL", [rating, review, bookingId]);
  return r.affectedRows;
}

// The latest reviews written ABOUT a user, newest first: as a driver (review_for_driver on rides they drove) and as a passenger
// (review_for_passenger on their own bookings). Only reviews that have text. [{ rating, review, role, at }]
async function reviewsForUser(conn, userId, { limit = 20 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const [rows] = await conn.query(
    `(SELECT b.rating_for_driver AS rating, b.review_for_driver AS review, 'driver' AS role, b.completed_at AS at, b.id AS booking_id
        FROM booking b JOIN ride r ON r.id = b.ride_id
        WHERE r.driver_id = ? AND b.status = 'completed' AND b.review_for_driver IS NOT NULL)
     UNION ALL
     (SELECT b.rating_for_passenger, b.review_for_passenger, 'passenger', b.completed_at, b.id
        FROM booking b WHERE b.passenger_id = ? AND b.status = 'completed' AND b.review_for_passenger IS NOT NULL)
     ORDER BY at DESC, booking_id DESC LIMIT ?`, [userId, userId, lim]);
  return rows.map(r => ({ rating: r.rating, review: r.review, role: r.role, at: r.at }));
}

module.exports = { pendingForUser, passengerSummaries, driverSummaries, ratingSummary, rateDriver, ratePassenger, reviewsForUser };
