// Maintenance broadcasts (UC-11 1a, NFR01): the Super Admin announces planned downtime at least 24 hours ahead. The announcement goes to every
// connected user as a socket event and to every active user with a device token as an FCM push.
const { AppError } = require('../lib/errors');
const { withTransaction } = require('../db/tx');
const userRepo = require('../db/userRepo');
const auditRepo = require('../db/auditRepo');
const { render } = require('../notifications/catalog');
const { INVALID_TOKEN_CODES } = require('../notifications/notifier');
const EVENTS = require('../sockets/events');
const { formatAmman } = require('../lib/time');

const MIN_NOTICE_MS = 24 * 3600 * 1000;
const BATCH = 500;

// Returns { recipients }: the number of device tokens a push was tried for.
async function send(deps, adminId, { message, downtimeStartsAt }, now) {
  if (downtimeStartsAt.getTime() < now.getTime() + MIN_NOTICE_MS) {
    throw new AppError('BROADCAST_TOO_LATE', 'Maintenance must be announced at least 24 hours before it starts.');
  }
  await withTransaction(deps.pool, conn => auditRepo.record(conn, { adminId, action: 'send_broadcast', targetType: 'broadcast', targetId: null, reason: message, now }));

  const params = { when: formatAmman(downtimeStartsAt), message };
  const { title, body, data } = render('MAINTENANCE', params);
  deps.notifier.dispatch([{ to: 'room', room: 'users:all', event: EVENTS.NOTIFICATION, payload: { type: 'MAINTENANCE', params, at: now.toISOString() } }]);

  let recipients = 0, afterId = 0;
  for (;;) {
    const targets = await userRepo.listPushTargets(deps.pool, { afterId, limit: BATCH });
    if (!targets.length) break;
    afterId = targets[targets.length - 1].id;
    recipients += targets.length;
    if (!deps.pushSender) continue;
    try {
      const results = await deps.pushSender.sendMany(targets.map(t => ({ token: t.device_token, title, body, data })));
      for (let i = 0; i < results.length; i++) {
        const err = results[i].error;
        if (!results[i].success && err && INVALID_TOKEN_CODES.has(err.code)) await userRepo.clearDeviceTokenIf(deps.pool, targets[i].id, targets[i].device_token);
      }
    } catch (err) {
      deps.logger.error({ err: err.message }, 'maintenance broadcast: a push batch failed'); // the announcement was recorded; the next batch still goes out
    }
  }
  return { recipients };
}

module.exports = { send, MIN_NOTICE_MS };
