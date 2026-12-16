// The Socket.io server (backend roadmap Part C9). Clients connect with `auth: { token }`, a user or an admin JWT, checked exactly
// like a REST request. Rooms: user:<id>; admin:<role>, admin:all and admin-user:<id>; ride:<id> (after ride:join).
const { Server } = require('socket.io');
const { z } = require('zod');
const EVENTS = require('./events');
const { authenticateUserToken, authenticateAdminToken } = require('../middleware/auth');
const { wholeSeconds } = require('../lib/clock');

const rideIdPayload = z.object({ rideId: z.coerce.number().int().min(1).max(2147483647) });
const locationPayload = z.object({
  rideId: z.number().int().min(1).max(2147483647),
  lng: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
  accuracy: z.number().finite().min(0).optional(),
}).strict();

// May this user follow the ride's live events? The driver, or a passenger whose booking is accepted or on board (F50).
async function mayFollowRide(pool, userId, rideId) {
  const [rides] = await pool.query('SELECT driver_id FROM ride WHERE id = ?', [rideId]);
  if (!rides.length) return false;
  if (rides[0].driver_id === userId) return true;
  const [rows] = await pool.query("SELECT 1 FROM booking WHERE ride_id = ? AND passenger_id = ? AND status IN ('accepted','on_board') LIMIT 1", [rideId, userId]);
  return rows.length > 0;
}

// deps: { pool, tokens, config, logger } (read when events arrive, so deps.notifier and later services can be added after this call).
function attachSockets(httpServer, deps) {
  const io = new Server(httpServer, { path: '/socket.io', cors: { origin: [...deps.config.corsOrigins] } });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (typeof token !== 'string' || token === '') return next(new Error('UNAUTHENTICATED'));
    try {
      let identity;
      try { identity = { kind: 'user', user: await authenticateUserToken(deps, token) }; }
      catch (_notAUser) { identity = { kind: 'admin', admin: await authenticateAdminToken(deps, token) }; }
      socket.data.identity = identity;
      return next();
    } catch (_err) {
      return next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', socket => {
    const { identity } = socket.data;
    if (identity.kind === 'user') {
      socket.join([`user:${identity.user.id}`, 'users:all']); // users:all receives broadcasts (maintenance notices)
    } else {
      socket.join([`admin:${identity.admin.role}`, 'admin:all', `admin-user:${identity.admin.id}`]);
    }

    socket.on(EVENTS.RIDE_JOIN, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const parsed = rideIdPayload.safeParse(payload);
        if (!parsed.success) return reply({ ok: false, error: 'VALIDATION_FAILED' });
        if (identity.kind !== 'user' || !(await mayFollowRide(deps.pool, identity.user.id, parsed.data.rideId))) return reply({ ok: false, error: 'FORBIDDEN' });
        await socket.join(`ride:${parsed.data.rideId}`);
        return reply({ ok: true });
      } catch (err) {
        deps.logger.error({ err: err.message }, 'ride:join failed');
        return reply({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    // The driver's position (F4: every 5 seconds). Only user sockets; the tracker checks that the sender drives that ride.
    socket.on(EVENTS.LOCATION_UPDATE, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        if (identity.kind !== 'user') return reply({ ok: false, error: 'NOT_RIDE_DRIVER' });
        const parsed = locationPayload.safeParse(payload);
        if (!parsed.success) return reply({ ok: false, error: 'VALIDATION_FAILED' });
        return reply(await deps.tracker.handleFix({ ...parsed.data, driverId: identity.user.id }, wholeSeconds(deps.clock.now())));
      } catch (err) {
        deps.logger.error({ err: err.message }, 'location:update failed');
        return reply({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on(EVENTS.RIDE_LEAVE, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const parsed = rideIdPayload.safeParse(payload);
      if (!parsed.success) return reply({ ok: false, error: 'VALIDATION_FAILED' });
      await socket.leave(`ride:${parsed.data.rideId}`);
      return reply({ ok: true });
    });
  });

  return io;
}

module.exports = { attachSockets };
