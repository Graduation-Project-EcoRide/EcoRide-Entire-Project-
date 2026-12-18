// Backend phase B24: Support's user and ride controls (UC-16, FR02, F5, F8, O11): search, a user's file, suspend, ban, reinstate, force-cancel.
// The order of the tests matters: they share the seed, and each step starts from what the one before left.
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { loadSpec } = require('../../src/app');
const { checksClean } = require('../helpers/scenario');
const userRepo = require('../../src/db/userRepo');
const rideRepo = require('../../src/db/rideRepo');
const bookingRepo = require('../../src/db/bookingRepo');
const walletRepo = require('../../src/db/walletRepo');
const password = require('../../src/lib/password');

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5, RAMI = 6, DANA = 7, LINA = 9;
const SUPPORT = 2, FINANCE = 3;
const A = { lng: 35.85, lat: 31.95 }, B = { lng: 35.95, lat: 31.95 };
const HOUR = 3600 * 1000, MIN = 60 * 1000;

let ctx, dispatch, n = 0;
const api = () => request(ctx.app);
const userAuth = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const adminAuth = async id => ({ Authorization: `Bearer ${await ctx.adminToken(id)}` });
const aget = async (path, admin = SUPPORT) => api().get(`/api/v1${path}`).set(await adminAuth(admin));
const apost = async (path, body = {}, admin = SUPPORT) => api().post(`/api/v1${path}`).set(await adminAuth(admin)).send(body);
const upost = async (id, path, body = {}) => api().post(`/api/v1${path}`).set(await userAuth(id)).send(body);
const row = async (table, id) => (await ctx.pool.query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];
const bal = async id => { const [[r]] = await ctx.pool.query('SELECT wallet_balance AS w, held_balance AS h FROM `user` WHERE id = ?', [id]); return { w: Number(r.w), h: Number(r.h) }; };
const sent = () => dispatch.mock.calls.flatMap(([items]) => items);
const lastAudit = async () => (await ctx.pool.query('SELECT admin_id, action, target_type, target_id, reason FROM audit_log ORDER BY id DESC LIMIT 1'))[0][0];
const at = ms => new Date(ctx.clock.now().getTime() + ms);

async function makeUser({ cents = 1000, driver = false } = {}) {
  const phone = '+96279010' + String(1000 + ++n).padStart(4, '0');
  const { id } = await userRepo.createInactive(ctx.pool, { fullName: `Person ${n}`, phone, passwordHash: await password.hash('Test@1234') });
  await userRepo.activate(ctx.pool, id);
  if (driver) {
    await ctx.pool.query(
      "INSERT INTO driver_profile (user_id, driver_status, plate_number, vehicle_model, vehicle_color, vehicle_type, seat_capacity, reverification_date) VALUES (?, 'approved', ?, 'Leaf', 'Red', 'electric', 4, '2031-01-01')",
      [id, `R24-${n}`]);
  }
  if (cents > 0) await walletRepo.post(ctx.pool, { userId: id, type: 'topup', amountCents: cents, cliqReference: `R24-${Date.now()}-${n}`, cliqTransferAt: new Date(), proofPath: 'p.png', processedBy: 3 });
  return id;
}
const directRide = async (departIn, driverId) => {
  const d = driverId || await makeUser({ driver: true });
  const rideId = await rideRepo.create(ctx.pool, {
    driverId: d, start: { address: 'a', coord: [A.lng, A.lat] }, end: { address: 'b', coord: [B.lng, B.lat] },
    routeCoords: [[A.lng, A.lat], [B.lng, B.lat]], stops: [], departureAt: at(departIn), estDurationMin: 18, seats: 2 });
  return { rideId, driverId: d };
};
// A request (and, with accept, an accepted booking) of `passengerId` on a ride, with its hold.
async function addBooking(rideId, passengerId, { accept = false } = {}) {
  const c = await ctx.pool.getConnection();
  try {
    await c.beginTransaction();
    expect(await walletRepo.hold(c, passengerId, 100)).toBe(true);
    const id = await bookingRepo.createPending(c, { rideId, passengerId, pickup: { address: 'p', coord: [35.86, 31.95] }, dropoff: { address: 'd', coord: [35.94, 31.95] }, plannedKm: 5, paymentMethod: 'wallet', now: at(-MIN) });
    if (accept) await bookingRepo.accept(c, id, ctx.clock.now());
    await c.commit();
    return id;
  } finally { c.release(); }
}

beforeAll(async () => {
  ctx = await makeApp();
  dispatch = jest.spyOn(ctx.deps.notifier, 'dispatch');
});
afterAll(async () => { await ctx.close(); rebuildTestDb(); });
beforeEach(() => dispatch.mockClear());

describe('finding users', () => {
  test('search by name, by phone in any format, by id; wildcards are plain characters; deleted users only on request', async () => {
    const byName = await aget('/admin/users?q=Layla');
    expect(byName.status).toBe(200);
    expect(byName.body.data.map(u => u.id)).toEqual([LAYLA]);
    expect(byName.body.data[0]).toMatchObject({ fullName: 'Layla Haddad', status: 'active', isDriver: true, driverStatus: 'approved' });
    expect(byName.body.data[0].balance).toMatch(/^\d+\.\d{2}$/);
    for (const q of ['+962791000004', '0791000004', '962791000004', '00962791000004']) expect([q, (await aget(`/admin/users?q=${encodeURIComponent(q)}`)).body.data.map(u => u.id)]).toEqual([q, [KHALED]]);
    expect((await aget('/admin/users?q=4')).body.data.map(u => u.id)).toEqual([KHALED]); // an id
    expect((await aget('/admin/users?q=%25')).body.data).toEqual([]); // a literal %, not "everything"
    expect((await aget('/admin/users?q=Nobody')).body.data).toEqual([]);

    const all = (await aget('/admin/users?pageSize=100')).body.data.map(u => u.id);
    expect(all).not.toContain(8); // the deleted user
    expect((await aget('/admin/users?status=deleted')).body.data.map(u => u.id)).toEqual([8]);
    expect((await aget('/admin/users?status=banned')).body.data.map(u => u.id)).toEqual([DANA]);
    const drivers = (await aget('/admin/users?isDriver=true&pageSize=100')).body.data.map(u => u.id);
    expect(drivers).toEqual(expect.arrayContaining([LAYLA, OMAR, NOUR])); // Nour's application is pending: still a driver profile
    expect(drivers).not.toContain(SARA);
    expect((await aget('/admin/users?isDriver=false&pageSize=100')).body.data.map(u => u.id)).toContain(SARA);
    expect((await aget('/admin/users?pageSize=2')).body.meta).toMatchObject({ pageSize: 2, hasMore: true });
    for (const q of ['status=nope', 'isDriver=maybe', 'pageSize=0']) expect([q, (await aget(`/admin/users?${q}`)).status]).toEqual([q, 422]);
  });

  test("a user's file: profile, driver role, latest bookings, rides and ledger, open tickets and flags; an unknown user is 404", async () => {
    const layla = (await aget('/admin/users/1')).body.data;
    expect(layla.user).toMatchObject({ id: LAYLA, status: 'active', failedLogins: 0, driver: { status: 'approved' } });
    expect(layla.user.wallet.balance).toMatch(/^\d+\.\d{2}$/);
    expect(layla.driverProfile).toMatchObject({ status: 'approved', vehicle: { plateNumber: '12-34567' } });
    expect(layla.recentRides.map(r => r.id)).toEqual(expect.arrayContaining([3, 4]));
    expect(layla.recentTransactions.length).toBeGreaterThan(0);

    // the answer has exactly the fields the API description promises (the admin website's types are generated from it)
    const { components: { schemas } } = loadSpec();
    const keysOf = name => Object.keys(schemas[name].properties).sort();
    expect(Object.keys(layla.user).sort()).toEqual([...keysOf('User'), 'failedLogins'].sort());
    expect(Object.keys(layla.driverProfile).sort()).toEqual(keysOf('UserDriver'));
    for (const row of layla.recentTransactions) expect(Object.keys(row).sort()).toEqual(keysOf('WalletTransaction'));

    const omar = (await aget('/admin/users/2')).body.data;
    expect(omar.openTickets.map(t => t.id)).toContain(1);
    expect(omar.flags.map(t => t.id)).toEqual([1]); // the open system_review ticket
    const sara = (await aget('/admin/users/3')).body.data;
    expect(sara.recentBookings.map(b => b.id)).toEqual(expect.arrayContaining([1, 4, 7]));
    expect(sara.openTickets.map(t => [t.id, t.category])).toEqual([[3, 'ride_dispute']]);
    expect(sara.flags).toEqual([]);

    const missing = await aget('/admin/users/999');
    expect([missing.status, missing.body.error.code]).toEqual([404, 'NOT_FOUND']);
    expect((await aget('/admin/users/1', FINANCE)).status).toBe(403);
    expect((await api().get('/api/v1/admin/users/1').set(await userAuth(SARA))).status).toBe(401);
  });
});

describe('force-cancelling a ride (F5)', () => {
  test('R5 (full): cancelled by support, both accepted bookings are refunded, nothing is charged, everybody is told', async () => {
    const detail = (await aget('/admin/rides/5')).body.data;
    expect(detail.ride).toMatchObject({ id: 5, status: 'full' });
    expect(detail.bookings.map(b => [b.id, b.status]).sort((x, y) => x[0] - y[0])).toEqual([[7, 'accepted'], [8, 'accepted'], [12, 'rejected']]);
    expect(detail.bookings[0].passenger.id).toEqual(expect.any(Number));

    const sara = await bal(SARA), khaled = await bal(KHALED), omar = await bal(OMAR);
    const res = await apost('/admin/rides/5/force-cancel', { reason: 'The driver cannot be reached' });
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledBookingIds).toEqual([7, 8]);
    expect(res.body.data.ride).toMatchObject({ status: 'cancelled', cancelledBy: 'support', cancelReason: 'The driver cannot be reached' });
    expect(await row('booking', 7)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', reason_code: 'SUPPORT_CANCELLED' });
    expect(await bal(SARA)).toEqual({ w: sara.w, h: sara.h - 1 });
    expect(await bal(KHALED)).toEqual({ w: khaled.w, h: khaled.h - 1 });
    expect(await bal(OMAR)).toEqual(omar); // no compensation, no commission
    expect((await ctx.pool.query("SELECT id FROM wallet_transaction WHERE ride_id = 5 AND type IN ('fare','commission','compensation','deposit_forfeit')"))[0]).toEqual([]);
    expect(await lastAudit()).toMatchObject({ admin_id: SUPPORT, action: 'force_cancel_ride', target_type: 'ride', target_id: 5, reason: 'The driver cannot be reached' });
    const items = sent();
    expect(items.filter(i => i.type === 'RIDE_CANCELLED_BY_SUPPORT').map(i => i.userId).sort()).toEqual([OMAR, SARA, KHALED].sort());
    expect(items.filter(i => i.event === 'ride:updated').map(i => i.payload.status)).toEqual(['cancelled', 'cancelled']);
    expect((await rideRepo.findById(ctx.pool, 5)).cancelled_by).toBe('support'); // not the driver: not a late cancellation
    const [[late]] = await ctx.pool.query("SELECT COUNT(*) AS n FROM support_ticket WHERE user_id = ? AND category = 'system_review' AND ride_id IS NULL", [OMAR]);
    expect(Number(late.n)).toBe(0);
    await checksClean(ctx.pool, expect);
  });

  test('an available ride with an accepted and a pending booking: both are cancelled by support and both deposits come back', async () => {
    const ride = await directRide(6 * HOUR);
    const accepted = await makeUser(), pending = await makeUser();
    const b1 = await addBooking(ride.rideId, accepted, { accept: true });
    const b2 = await addBooking(ride.rideId, pending);
    const driverBefore = await bal(ride.driverId);

    dispatch.mockClear();
    const res = await apost(`/admin/rides/${ride.rideId}/force-cancel`, { reason: 'Vehicle reported stolen' });
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledBookingIds).toEqual([b1, b2]);
    expect(await row('booking', b1)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', reason_code: 'SUPPORT_CANCELLED' });
    expect(await row('booking', b2)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', reason_code: 'SUPPORT_CANCELLED' });
    expect(await bal(accepted)).toEqual({ w: 10, h: 0 });
    expect(await bal(pending)).toEqual({ w: 10, h: 0 });
    expect(await bal(ride.driverId)).toEqual(driverBefore); // no compensation although the departure is close
    expect(await row('ride', ride.rideId)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', cancel_reason: 'Vehicle reported stolen' });
    expect(sent().filter(i => i.type === 'RIDE_CANCELLED_BY_SUPPORT').map(i => i.userId).sort((x, y) => x - y)).toEqual([ride.driverId, accepted, pending].sort((x, y) => x - y));
    await checksClean(ctx.pool, expect);
  });

  test('a completed ride, an expired ride and one that is already cancelled are refused; an unknown ride is 404; a reason is required', async () => {
    for (const rideId of [1, 7, 5]) {
      const res = await apost(`/admin/rides/${rideId}/force-cancel`, { reason: 'x' });
      expect([rideId, res.status, res.body.error.code]).toEqual([rideId, 409, 'RIDE_NOT_CANCELLABLE']);
    }
    expect((await apost('/admin/rides/99999/force-cancel', { reason: 'x' })).status).toBe(404);
    expect((await aget('/admin/rides/99999')).status).toBe(404);
    expect((await apost('/admin/rides/4/force-cancel', {})).status).toBe(422);
    expect((await apost('/admin/rides/4/force-cancel', { reason: 'x' }, FINANCE)).status).toBe(403);
    expect((await row('ride', 4)).status).toBe('available');
  });
});

describe('suspending, reinstating and banning', () => {
  test("suspending Layla: R4 is cancelled by the system with full refunds, R3 in progress is left alone, her sessions end, everybody is told", async () => {
    const khaled = await bal(KHALED), nour = await bal(NOUR);
    const oldToken = await userAuth(LAYLA); // a session that exists before the suspension
    const res = await apost('/admin/users/1/suspend', { reason: 'Reported by several passengers' });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: LAYLA, status: 'suspended' });
    expect(res.body.data.cancelledRideIds).toEqual([4]);
    expect(res.body.data.cancelledBookingIds).toEqual([5, 6]);

    expect(await row('ride', 4)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', cancel_reason: 'driver_suspended' });
    expect(await row('booking', 5)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'driver_suspended' });
    expect(await row('booking', 6)).toMatchObject({ status: 'cancelled', cancelled_by: 'system' });
    expect(await bal(KHALED)).toEqual({ w: khaled.w, h: khaled.h - 1 }); // held 3.00 -> 2.00
    expect(await bal(NOUR)).toEqual({ w: nour.w, h: nour.h - 1 });
    expect((await row('ride', 3)).status).toBe('in_progress'); // the ride in progress may finish
    expect((await row('booking', 4)).status).toBe('on_board');

    expect((await api().get('/api/v1/me').set(oldToken)).status).toBe(401); // every older session ended
    const fresh = await api().get('/api/v1/me').set(await userAuth(LAYLA)); // a token made now carries the new version, but the account is suspended
    expect([fresh.status, fresh.body.error.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    const login = await api().post('/api/v1/auth/login').send({ phone: '0791000001', password: 'Test@1234' });
    expect([login.status, login.body.error.code]).toEqual([403, 'ACCOUNT_SUSPENDED']);
    expect(await lastAudit()).toMatchObject({ admin_id: SUPPORT, action: 'suspend_user', target_type: 'user', target_id: LAYLA, reason: 'Reported by several passengers' });

    const items = sent();
    expect(items.find(i => i.type === 'ACCOUNT_SUSPENDED')).toEqual({ to: 'user', userId: LAYLA, type: 'ACCOUNT_SUSPENDED', params: { reason: 'Reported by several passengers' } });
    expect(items).toContainEqual({ to: 'disconnect', userId: LAYLA });
    expect(items.findIndex(i => i.type === 'ACCOUNT_SUSPENDED')).toBeLessThan(items.findIndex(i => i.to === 'disconnect')); // the push goes first
    expect(items.filter(i => i.type === 'RIDE_CANCELLED_DRIVER_SUSPENDED').map(i => [i.userId, i.params.bookingId]).sort()).toEqual([[KHALED, 5], [NOUR, 6]]);
    await checksClean(ctx.pool, expect);
  });

  test('a suspended account cannot be suspended again; reinstating brings it back and login works; Dana is banned for good', async () => {
    const again = await apost('/admin/users/1/suspend', { reason: 'x' });
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_ACCOUNT_STATE']);

    dispatch.mockClear();
    const res = await apost('/admin/users/1/reinstate', { reason: 'The reports were wrong' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.status).toBe('active');
    expect(sent()).toContainEqual({ to: 'user', userId: LAYLA, type: 'ACCOUNT_REINSTATED', params: {} });
    expect(await lastAudit()).toMatchObject({ action: 'reinstate_user', target_id: LAYLA });
    expect((await api().post('/api/v1/auth/login').send({ phone: '0791000001', password: 'Test@1234' })).status).toBe(200);
    expect((await ctx.pool.query('SELECT driver_status FROM driver_profile WHERE user_id = 1'))[0][0].driver_status).toBe('approved'); // the role is untouched

    const banned = await apost('/admin/users/7/reinstate', { reason: 'x' });
    expect([banned.status, banned.body.error.code]).toEqual([409, 'BAN_IS_PERMANENT']);
    expect((await apost('/admin/users/3/reinstate', { reason: 'x' })).body.error.code).toBe('INVALID_ACCOUNT_STATE'); // active
    expect((await apost('/admin/users/9/reinstate', { reason: 'x' })).body.error.code).toBe('INVALID_ACCOUNT_STATE'); // not verified
    expect((await apost('/admin/users/999/reinstate', { reason: 'x' })).status).toBe(404);
    expect((await apost('/admin/users/8/suspend', { reason: 'x' })).status).toBe(404); // deleted
  });

  test("suspending a passenger: pending and accepted bookings are cancelled and released, the drivers are told, a booking on board is left alone", async () => {
    const one = await directRide(5 * HOUR), two = await directRide(7 * HOUR);
    const p = await makeUser();
    const accepted = await addBooking(one.rideId, p, { accept: true });
    const pending = await addBooking(two.rideId, p);
    expect((await bal(p)).h).toBe(2);
    expect((await row('ride', one.rideId)).seats_available).toBe(1);

    const res = await apost(`/admin/users/${p}/suspend`, { reason: 'Abusive messages' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ cancelledRideIds: [], cancelledBookingIds: [accepted, pending] });
    expect(await row('booking', accepted)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'ACCOUNT_SUSPENDED' });
    expect(await row('booking', pending)).toMatchObject({ status: 'cancelled', cancelled_by: 'system', reason_code: 'ACCOUNT_SUSPENDED' });
    expect(await bal(p)).toEqual({ w: 10, h: 0 });
    expect((await row('ride', one.rideId)).seats_available).toBe(2); // the seat is back
    const told = sent().filter(i => i.type === 'BOOKING_CANCELLED_BY_SYSTEM').map(i => [i.userId, i.params.bookingId]);
    expect(told).toEqual([[one.driverId, accepted]]); // only an ACCEPTED booking is news to the driver

    // Sara has a booking on board (R3) and nothing else live: it stays
    const res2 = await apost('/admin/users/3/suspend', { reason: 'Payment fraud suspected' });
    expect(res2.status).toBe(200);
    expect(res2.body.data.cancelledBookingIds).toEqual([]);
    expect((await row('booking', 4)).status).toBe('on_board');
    expect((await row('ride', 3)).status).toBe('in_progress');
    await checksClean(ctx.pool, expect);
  });

  test('a ban: from active or suspended, live bookings are cancelled and released; a banned, unverified or unknown account is refused', async () => {
    const ride = await directRide(6 * HOUR);
    const p = await makeUser();
    const live = await addBooking(ride.rideId, p, { accept: true });
    const oldToken = await userAuth(p);
    const res = await apost(`/admin/users/${p}/ban`, { reason: 'Fraud' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.status).toBe('banned');
    expect(res.body.data.cancelledBookingIds).toEqual([live]);
    expect(await bal(p)).toEqual({ w: 10, h: 0 });
    expect(await lastAudit()).toMatchObject({ action: 'ban_user', target_id: p, reason: 'Fraud' });
    expect(sent().find(i => i.type === 'ACCOUNT_BANNED')).toMatchObject({ userId: p, params: { reason: 'Fraud' } });
    expect((await api().get('/api/v1/me').set(oldToken)).status).toBe(401);
    expect((await api().get('/api/v1/me').set(await userAuth(p))).body.error.code).toBe('ACCOUNT_BANNED');

    const ban2 = await apost('/admin/users/3/ban', { reason: 'Escalated from the suspension' }); // Sara: suspended -> banned
    expect(ban2.status).toBe(200);
    expect(ban2.body.data.user.status).toBe('banned');
    for (const id of [p, DANA]) expect([id, (await apost(`/admin/users/${id}/ban`, { reason: 'x' })).body.error.code]).toEqual([id, 'INVALID_ACCOUNT_STATE']);
    expect((await apost(`/admin/users/${LINA}/ban`, { reason: 'x' })).body.error.code).toBe('INVALID_ACCOUNT_STATE');
    expect((await apost('/admin/users/999/ban', { reason: 'x' })).status).toBe(404);
    expect((await apost('/admin/users/6/ban', {})).status).toBe(422);
    expect((await ctx.pool.query('SELECT status FROM `user` WHERE id = ?', [RAMI]))[0][0].status).toBe('suspended');
    await checksClean(ctx.pool, expect);
  });

  test('a ban freezes the wallet; once nothing is held Finance can pay the balance out (F9)', async () => {
    const res = await apost('/admin/users/4/ban', { reason: 'Repeated no-pays' });
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledBookingIds).toEqual([]); // booking 5 went with Layla's suspension, booking 8 with R5
    const payout = { payoutName: 'Khaled Ahmad Ali Mansour', payoutAlias: 'khaled.cliq', reason: 'Ban payout' };
    const refused = await apost('/admin/finance/users/4/payout', payout, FINANCE);
    expect([refused.status, refused.body.error.code]).toEqual([409, 'PAYOUT_NOT_ALLOWED']); // 1.00 is still held for the disputed cash booking 14
    expect((await bal(KHALED)).h).toBe(1);
    expect((await apost('/admin/support/bookings/14/cash-decision', { outcome: 'paid', reason: 'Settled by phone' })).status).toBe(200);
    expect((await bal(KHALED)).h).toBe(0);
    const paid = await apost('/admin/finance/users/4/payout', payout, FINANCE);
    expect(paid.status).toBe(201);
    expect((await bal(KHALED)).w).toBe(0);
    await checksClean(ctx.pool, expect);
  });
});

describe('force-cancelling a ride in progress', () => {
  test('R3: the ride and Sara\'s on-board booking are cancelled by support, her deposit comes back, no fare or commission is posted, the tracker forgets it', async () => {
    ctx.deps.tracker.begin(3);
    const sara = await bal(SARA);
    const res = await apost('/admin/rides/3/force-cancel', { reason: 'Safety report, the car is being stopped' });
    expect(res.status).toBe(200);
    expect(res.body.data.cancelledBookingIds).toEqual([4]);
    expect(res.body.data.ride).toMatchObject({ status: 'cancelled', cancelledBy: 'support' });
    expect(await row('ride', 3)).toMatchObject({ status: 'cancelled', cancelled_by: 'support' });
    expect(await row('booking', 4)).toMatchObject({ status: 'cancelled', cancelled_by: 'support', reason_code: 'SUPPORT_CANCELLED', fare: null, payment_status: null });
    expect((await row('booking', 13)).status).toBe('no_show'); // the no-show is history: left as it was
    expect(await bal(SARA)).toEqual({ w: sara.w, h: sara.h - 1 });
    expect((await ctx.pool.query("SELECT id FROM wallet_transaction WHERE ride_id = 3 AND type IN ('fare','commission','compensation')"))[0]).toEqual([]);
    expect(ctx.deps.tracker.kmFor(3)).toBeNull();
    const items = sent();
    expect(items).toContainEqual({ to: 'user', userId: SARA, type: 'RIDE_CANCELLED_BY_SUPPORT', params: { bookingId: 4, rideId: 3 } });
    expect(items).toContainEqual({ to: 'user', userId: LAYLA, type: 'RIDE_CANCELLED_BY_SUPPORT', params: { rideId: 3 } });
    expect(items.some(i => i.event === 'ride:updated' && i.room === 'ride:3' && i.payload.status === 'cancelled')).toBe(true);
    expect((await apost('/admin/rides/3/force-cancel', { reason: 'again' })).body.error.code).toBe('RIDE_NOT_CANCELLABLE');
    await checksClean(ctx.pool, expect);
  });
});

describe('races', () => {
  test('two suspensions at the same moment: one wins, the other is INVALID_ACCOUNT_STATE, and everything is cancelled once', async () => {
    const ride = await directRide(8 * HOUR);
    const p = await makeUser();
    await addBooking(ride.rideId, p, { accept: true });
    const [a, b] = await Promise.all([apost(`/admin/users/${p}/suspend`, { reason: 'one' }), apost(`/admin/users/${p}/suspend`, { reason: 'two' })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a, b].find(r => r.status === 409).body.error.code).toBe('INVALID_ACCOUNT_STATE');
    expect(await bal(p)).toEqual({ w: 10, h: 0 });
    expect((await row('ride', ride.rideId)).seats_available).toBe(2);
    await checksClean(ctx.pool, expect);
  });

  test('suspending a passenger while they request a seat: no server error and no hold is left without a live booking', async () => {
    for (let round = 0; round < 4; round++) {
      const ride = await directRide(9 * HOUR + round * 10 * MIN);
      const p = await makeUser();
      const [sus, req] = await Promise.all([
        apost(`/admin/users/${p}/suspend`, { reason: 'race' }),
        upost(p, '/bookings', { rideId: ride.rideId, pickup: { address: 'p', lng: 35.86, lat: 31.95 }, dropoff: { address: 'd', lng: 35.94, lat: 31.95 }, paymentMethod: 'wallet' })]);
      expect(sus.status).toBe(200);
      expect([201, 401, 403, 422]).toContain(req.status); // it may win the race (201), find the account suspended (401, 403), or fail at the hold, which needs an active user (422)
      const [[live]] = await ctx.pool.query("SELECT COUNT(*) AS n FROM booking WHERE passenger_id = ? AND status IN ('pending','accepted','on_board')", [p]);
      const held = (await bal(p)).h;
      // a request that won the race and committed after the suspension finished is the only way to hold something: then the holds match the live bookings
      expect(held).toBe(Number(live.n));
    }
    await checksClean(ctx.pool, expect);
  });
});
