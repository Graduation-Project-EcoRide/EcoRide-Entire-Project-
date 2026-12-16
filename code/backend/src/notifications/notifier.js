// Delivers what services decide to tell people (UC-11): a Socket.io event, an FCM push, or an admin dashboard alert.
// Controllers call dispatch(items) AFTER the transaction has committed and do not wait for it; a failed send never fails a request.
//
// An item is one of:
//   { to: 'user', userId, type, params }          -> socket event `notification` to the user's room + an FCM push (retried)
//   { to: 'admins', roles: [...], event, payload } -> socket event to the admin rooms of those roles (no roles = every admin)
//   { to: 'room', room, event, payload }           -> socket event to one room
//   { to: 'disconnect', userId | adminId }         -> close that account's sockets (its tokens were revoked)
//
// Push retries (F15): in memory, after each delay in retryDelays (default 1 s, 5 s, 30 s), then the failure is logged. FCM tokens that
// FCM says are invalid or unregistered are cleared in the database and never retried (UC-11 5b). No table stores attempts.
const { render } = require('./catalog');
const { realClock } = require('../lib/clock');
const userRepo = require('../db/userRepo');
const EVENTS = require('../sockets/events');
const { counts } = require('../services/countsService');

const INVALID_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

function createNotifier({ pool, io = null, pushSender = null, logger, clock = realClock, retryDelays = [1000, 5000, 30000], sendTimeoutMs = 5000, countsDelayMs = 1000 }) {
  let socketServer = io;
  let countsTimer = null;
  const log = logger || { info() {}, warn() {}, error() {}, debug() {} };

  // One send attempt with a timeout (NFR02: dispatched within 5 s). Returns 'ok', 'invalid' (token cleared) or 'retry'.
  async function attempt(userId, token, message) {
    let timer;
    try {
      await Promise.race([
        pushSender.send(message),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('push timed out'), { code: 'push/timeout' })), sendTimeoutMs); }),
      ]);
      return 'ok';
    } catch (err) {
      if (INVALID_TOKEN_CODES.has(err && err.code)) {
        await userRepo.clearDeviceTokenIf(pool, userId, token).catch(e => log.error({ err: e.message }, 'could not clear an invalid device token'));
        return 'invalid';
      }
      log.warn({ userId, code: err && err.code }, 'push attempt failed');
      return 'retry';
    } finally {
      clearTimeout(timer);
    }
  }

  function scheduleRetries(userId, token, message, index = 0) {
    if (index >= retryDelays.length) {
      log.error({ userId, type: message.data.type, attempts: retryDelays.length + 1 }, 'push failed after every retry');
      return;
    }
    setTimeout(async () => {
      const result = await attempt(userId, token, message);
      if (result === 'retry') scheduleRetries(userId, token, message, index + 1);
    }, retryDelays[index]).unref();
  }

  async function toUser({ userId, type, params = {} }) {
    const message = render(type, params);
    if (socketServer) socketServer.to(`user:${userId}`).emit(EVENTS.NOTIFICATION, { type, params, at: clock.now().toISOString() });
    if (!pushSender) return;
    const [rows] = await pool.query('SELECT device_token FROM `user` WHERE id = ?', [userId]);
    const token = rows.length ? rows[0].device_token : null;
    if (!token) return; // no device registered: the app shows the latest state when it opens (NFR02)
    const result = await attempt(userId, token, { token, ...message });
    if (result === 'retry') scheduleRetries(userId, token, { token, ...message });
  }

  // The dashboard counters (UC-11, F44). Whenever a queue may have changed, the counts are recomputed and sent to every admin as `admin:counts`, at most once
  // per `countsDelayMs` (a trailing debounce: the first change starts the clock, every change inside that time is covered by the one computation at its end,
  // which reads the database as it is then). Nothing is computed when no socket server is attached, and a failure is only logged.
  function countsChanged() {
    if (!socketServer || countsTimer) return;
    countsTimer = setTimeout(async () => {
      countsTimer = null;
      try { socketServer.to('admin:all').emit(EVENTS.ADMIN_COUNTS, await counts(pool, clock.now())); }
      catch (err) { log.error({ err: err.message }, 'admin counts failed'); }
    }, countsDelayMs);
    countsTimer.unref();
  }

  function toAdmins({ roles, event, payload }) {
    countsChanged(); // an alert to admins means a queue grew
    if (!socketServer) return;
    const rooms = roles && roles.length ? roles.map(r => `admin:${r}`) : ['admin:all'];
    let target = socketServer;
    for (const room of rooms) target = target.to(room);
    target.emit(event, payload);
  }

  async function handle(item) {
    switch (item.to) {
      case 'user': return toUser(item);
      case 'admins': return toAdmins(item);
      case 'room': if (socketServer) socketServer.to(item.room).emit(item.event, item.payload); return undefined;
      case 'disconnect':
        if (socketServer) socketServer.in(item.adminId !== undefined ? `admin-user:${item.adminId}` : `user:${item.userId}`).disconnectSockets(true);
        return undefined;
      default: throw new RangeError(`Unknown notification target: ${item.to}`);
    }
  }

  return {
    // Resolves when the first delivery attempt of every item has finished (retries continue in the background).
    async dispatch(items) {
      await Promise.all(items.map(item => handle(item).catch(err => log.error({ err: err.message, item: item.to }, 'notification failed'))));
    },
    // Called after an admin action that can shrink or change a queue (a decision on an item, a top-up, a withdrawal or a ticket).
    countsChanged,
    // The Socket.io server is created after the HTTP server, so it is attached afterwards.
    setIo(server) { socketServer = server; },
  };
}

module.exports = { createNotifier, INVALID_TOKEN_CODES };
