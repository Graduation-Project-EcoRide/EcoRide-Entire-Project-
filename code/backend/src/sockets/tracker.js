// Live driver location during a ride (FR11, NFR02, FR05: positions are NOT stored; F4, F44, F50).
// The tracker keeps, in memory and per ride in progress: the last position and time, the distance driven so far, and the bookings that have a
// GPS gap. Only the running distance is written to the database (ride.actual_km, so a restart can continue from it).
// After a server restart there is no state: `ensure` rebuilds it from the database and counts every passenger on board as a gap (F44), because
// nobody knows what the app sent while the server was away.
//
// Two safeguards (review after B26):
//  - The fixes of one ride are handled ONE AT A TIME (a promise chain per ride). Handling a fix awaits the database in the middle, and without the chain two
//    fixes that arrive together (a phone that reconnects sends its buffered fixes in a burst) could both pass the throttle and both measure from the same
//    point, counting the distance twice.
//  - A fix that would mean driving faster than GPS_MAX_SPEED_KMH since the last counted point is a GPS glitch: it is ignored (IMPLAUSIBLE_JUMP), adds no
//    distance and is not shown to the passengers. The last good point stays; if the glitches go on, the silence turns into a normal GPS gap after 5 minutes
//    (and those passengers are charged by their planned distance, F44).
const turf = require('@turf/turf');
const rideRepo = require('../db/rideRepo');
const EVENTS = require('./events');
const { JORDAN } = require('../lib/validate');
const { GPS_GAP_MIN, GPS_MIN_INTERVAL_SEC, GPS_MAX_ACCURACY_M, GPS_MIN_MOVE_KM, GPS_MAX_SPEED_KMH } = require('../config/rules');

const round2 = n => Math.round(n * 100) / 100;
const MIN = 60 * 1000, HOUR = 60 * MIN;
const inJordan = (lng, lat) => lng >= JORDAN.minLng && lng <= JORDAN.maxLng && lat >= JORDAN.minLat && lat <= JORDAN.maxLat;

// deps: { pool, logger, notifier }. The notifier is read when a fix arrives (it is created before the sockets are attached).
function createTracker({ pool, logger, notifier }) {
  const states = new Map(); // rideId -> { lastPos, lastPosAt, lastAt, lastShown, km, gapBookingIds }
  const drivers = new Map(); // rideId -> driver id (read once)
  const queues = new Map(); // rideId -> the promise of the last fix being handled

  const onBoardIds = async (conn, rideId) => (await conn.query("SELECT id FROM booking WHERE ride_id = ? AND status = 'on_board'", [rideId]))[0].map(b => b.id);
  const fresh = (km = 0, gaps = []) => ({ lastPos: null, lastPosAt: null, lastAt: null, lastShown: null, km, gapBookingIds: new Set(gaps) });
  const isGap = (s, now) => s.lastAt === null || now.getTime() - s.lastAt.getTime() > GPS_GAP_MIN * MIN;

  // The state of a ride in progress, rebuilt after a restart if needed. Returns null when the ride is not in progress.
  async function ensure(conn, rideId) {
    const existing = states.get(rideId);
    if (existing) return existing;
    const [rows] = await conn.query('SELECT status, actual_km, driver_id FROM ride WHERE id = ?', [rideId]);
    if (!rows.length || rows[0].status !== 'in_progress') return null;
    const state = fresh(Number(rows[0].actual_km ?? 0), await onBoardIds(conn, rideId)); // F44: a restart counts as a gap
    if (states.has(rideId)) return states.get(rideId); // built by someone else while this one waited for the database
    states.set(rideId, state);
    drivers.set(rideId, rows[0].driver_id);
    return state;
  }

  async function handleOne({ rideId, driverId, lng, lat, accuracy }, now) {
    if (!drivers.has(rideId)) {
      const [rows] = await pool.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
      if (!rows.length) return { ok: false, error: 'NOT_RIDE_DRIVER' };
      drivers.set(rideId, rows[0].driver_id);
    }
    if (drivers.get(rideId) !== driverId) return { ok: false, error: 'NOT_RIDE_DRIVER' };
    const state = await ensure(pool, rideId);
    if (!state) { drivers.delete(rideId); return { ok: false, error: 'RIDE_NOT_IN_PROGRESS' }; }
    if (!inJordan(lng, lat)) return { ok: false, error: 'OUTSIDE_JORDAN' };

    if (state.lastAt && now.getTime() - state.lastAt.getTime() < GPS_MIN_INTERVAL_SEC * 1000) return { ok: true, ignored: 'THROTTLED' };
    if (accuracy !== undefined && accuracy > GPS_MAX_ACCURACY_M) return { ok: true, ignored: 'LOW_ACCURACY' };

    const d = state.lastPos ? turf.distance(state.lastPos, [lng, lat], { units: 'kilometers' }) : 0;
    if (state.lastPos && d >= GPS_MIN_MOVE_KM) {
      const hours = Math.max(now.getTime() - state.lastPosAt.getTime(), 1000) / HOUR;
      if (d / hours > GPS_MAX_SPEED_KMH) return { ok: true, ignored: 'IMPLAUSIBLE_JUMP' }; // nothing changes: not even lastAt
    }

    // No fix for more than 5 minutes: everyone on board lost part of the trip's distance (F44).
    if (state.lastAt && isGap(state, now)) for (const id of await onBoardIds(pool, rideId)) state.gapBookingIds.add(id);

    if (!state.lastPos) {
      state.lastPos = [lng, lat];
      state.lastPosAt = now;
    } else if (d >= GPS_MIN_MOVE_KM) {
      // A move under 10 m is GPS noise: it adds nothing, and the reference point stays, so a slow crawl still adds up once it is far enough.
      state.km += d;
      state.lastPos = [lng, lat];
      state.lastPosAt = now;
      await rideRepo.updateActualKm(pool, rideId, state.km.toFixed(2));
    }
    state.lastAt = now; // server time, not the phone's
    // The position is shown to the people on the ride and then forgotten (FR05): it is not stored.
    state.lastShown = { lng, lat };
    if (notifier) notifier.dispatch([{ to: 'room', room: `ride:${rideId}`, event: EVENTS.RIDE_LOCATION, payload: { rideId, lng, lat, at: now.toISOString() } }]);
    if (logger && logger.debug) logger.debug({ rideId, km: state.km }, 'fix');
    return { ok: true, km: round2(state.km) };
  }

  return {
    // A ride has just started in this process.
    begin(rideId) { states.set(rideId, fresh()); },

    ensure,

    // One position from the driver's app. Returns { ok: true, km } | { ok: true, ignored } | { ok: false, error }. One ride's fixes run one after the other.
    handleFix(fix, now) {
      const previous = queues.get(fix.rideId) || Promise.resolve();
      const run = previous.then(() => handleOne(fix, now));
      const tail = run.catch(() => {});
      queues.set(fix.rideId, tail);
      tail.then(() => { if (queues.get(fix.rideId) === tail) queues.delete(fix.rideId); }); // an idle ride keeps no queue
      return run;
    },

    kmFor(rideId) { const s = states.get(rideId); return s ? round2(s.km) : null; },

    // The last position the driver sent, kept in memory only. null before the first fix, after a restart, or when the ride is not tracked.
    lastLocation(rideId) {
      const s = states.get(rideId);
      return s && s.lastShown ? { ...s.lastShown, at: s.lastAt } : null;
    },

    // A passenger boarded: their trip starts clean.
    onBoard(rideId, bookingId) { const s = states.get(rideId); if (s) s.gapBookingIds.delete(bookingId); },

    // The same answer as droppedOff, without using the flag up. Services ask this INSIDE their transaction and call clearGap after the commit,
    // so a transaction that is rolled back or run again does not lose a gap.
    peekGap(rideId, bookingId, now) {
      const s = states.get(rideId);
      return !s || s.gapBookingIds.has(bookingId) || isGap(s, now);
    },
    clearGap(rideId, bookingId) { const s = states.get(rideId); if (s) s.gapBookingIds.delete(bookingId); },

    // A passenger is dropped off. { gap }: true when their trip had a GPS gap, when nothing was tracked, or when the last fix is too old.
    droppedOff(rideId, bookingId, now) {
      const s = states.get(rideId);
      if (!s) return { gap: true };
      const gap = s.gapBookingIds.has(bookingId) || isGap(s, now);
      s.gapBookingIds.delete(bookingId);
      return { gap };
    },

    // The ride ended or was cancelled: forget it.
    end(rideId) { states.delete(rideId); drivers.delete(rideId); },
  };
}

module.exports = { createTracker };
