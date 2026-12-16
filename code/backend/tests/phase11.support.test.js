// Phase 11: chat, ratings and support tickets.
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const paymentRepo = require('../src/db/paymentRepo');
const walletRepo = require('../src/db/walletRepo');
const messageRepo = require('../src/db/messageRepo');
const ratingRepo = require('../src/db/ratingRepo');
const ticketRepo = require('../src/db/ticketRepo');
const { completeRide } = require('../src/services/completion');
const S = require('./helpers/scenario');
const { LAYLA, SUPPORT, DEP, NOW, at, MIN, HOUR } = S;

const pool = createPool(config.db.testName);
afterAll(async () => { await pool.end(); });
async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}
const clean = c => S.checksClean(c, expect);
const END = at(DEP, 45 * MIN);
const count = async (c, table, where = '1 = 1', params = []) => (await c.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE ${where}`, params))[0][0].n;

describe('chat (messageRepo)', () => {
  // seeded booking 5: accepted, passenger Khaled (4), ride 4 driven by Layla (1); booking 6 is Nour's pending request on the same ride
  test('the passenger and the driver can write on an accepted booking, and the message is stored', () => t(async c => {
    const before = await count(c, 'message', 'booking_id = 5');
    const fromPassenger = await messageRepo.send(c, { bookingId: 5, senderId: 4, body: 'I am at the entrance', now: NOW });
    const fromDriver = await messageRepo.send(c, { bookingId: 5, senderId: LAYLA, body: 'On my way' });
    expect(fromPassenger).toEqual(expect.any(Number));
    expect(fromDriver).toBeGreaterThan(fromPassenger);
    expect(await count(c, 'message', 'booking_id = 5')).toBe(before + 2);
    const [msg] = (await c.query('SELECT sender_id, body, sent_at FROM message WHERE id = ?', [fromPassenger]))[0];
    expect(msg).toEqual({ sender_id: 4, body: 'I am at the entrance', sent_at: NOW });
  }));

  test('a pending booking can chat too (F54): the passenger and the driver both write', () => t(async c => {
    const before = await count(c, 'message');
    expect(await messageRepo.send(c, { bookingId: 6, senderId: 5, body: 'Hello?' })).toEqual(expect.any(Number)); // Nour, pending
    expect(await messageRepo.send(c, { bookingId: 6, senderId: LAYLA, body: 'Hello' })).toEqual(expect.any(Number)); // the driver
    expect(await count(c, 'message')).toBe(before + 2);
  }));

  test('a stranger as sender affects 0 rows', () => t(async c => {
    const before = await count(c, 'message');
    expect(await messageRepo.send(c, { bookingId: 5, senderId: 3, body: 'I am not part of this' })).toBeNull(); // Sara
    expect(await messageRepo.send(c, { bookingId: 5, senderId: 2, body: 'Neither am I' })).toBeNull(); // another driver
    expect(await messageRepo.send(c, { bookingId: 5, senderId: 5, body: 'Nor me' })).toBeNull(); // the other passenger on the ride
    expect(await count(c, 'message')).toBe(before);
  }));

  test('only pending and accepted bookings can chat: not completed, cancelled, rejected, expired or unknown ones', () => t(async c => {
    for (const bookingId of [1, 9, 12, 11, 13, 14, 999999]) {
      const driver = bookingId === 999999 ? LAYLA : (await c.query('SELECT r.driver_id AS d FROM booking b JOIN ride r ON r.id = b.ride_id WHERE b.id = ?', [bookingId]))[0][0].d;
      expect(await messageRepo.send(c, { bookingId, senderId: driver, body: 'hi' })).toBeNull();
    }
  }));

  test('1,000 characters are accepted; 1,001 characters, empty and blank messages are rejected', () => t(async c => {
    expect(await messageRepo.send(c, { bookingId: 5, senderId: 4, body: 'a'.repeat(1000) })).toEqual(expect.any(Number));
    expect((await c.query('SELECT CHAR_LENGTH(body) AS n FROM message WHERE booking_id = 5 ORDER BY id DESC LIMIT 1'))[0][0].n).toBe(1000);
    await expect(messageRepo.send(c, { bookingId: 5, senderId: 4, body: 'a'.repeat(1001) })).rejects.toThrow(RangeError);
    await expect(messageRepo.send(c, { bookingId: 5, senderId: 4, body: '' })).rejects.toThrow(RangeError);
    await expect(messageRepo.send(c, { bookingId: 5, senderId: 4, body: '   \n' })).rejects.toThrow(RangeError);
    await expect(messageRepo.send(c, { bookingId: 5, senderId: 4, body: undefined })).rejects.toThrow(RangeError);
  }));

  test('characters are counted as MySQL counts them: 1,000 emoji fit, 1,001 do not; Arabic text works', () => t(async c => {
    expect(await messageRepo.send(c, { bookingId: 5, senderId: 4, body: '😀'.repeat(1000) })).toEqual(expect.any(Number));
    await expect(messageRepo.send(c, { bookingId: 5, senderId: 4, body: '😀'.repeat(1001) })).rejects.toThrow(RangeError);
    const arabic = 'مرحبا، أنا أنتظر عند المدخل';
    const id = await messageRepo.send(c, { bookingId: 5, senderId: 4, body: arabic });
    expect((await c.query('SELECT body FROM message WHERE id = ?', [id]))[0][0].body).toBe(arabic);
  }));

  test('listForBooking: oldest first, only newer than `after`, with a limit; the seeded chat reads back', () => t(async c => {
    const list = await messageRepo.listForBooking(c, 5);
    expect(list.map(m => m.sender_id)).toEqual([4, 1, 4]); // Khaled, Layla, Khaled
    expect(list.map(m => m.body)).toEqual(['Hi, can you pick me up in front of the Abdali Mall?', 'Sure, I will be there five minutes before departure.', 'Great, thank you!']);
    const second = await messageRepo.send(c, { bookingId: 5, senderId: LAYLA, body: 'one more', now: at(new Date(), HOUR) });
    expect((await messageRepo.listForBooking(c, 5, { after: list[2].id })).map(m => m.id)).toEqual([second]);
    expect(await messageRepo.listForBooking(c, 5, { limit: 2 })).toHaveLength(2);
    expect(await messageRepo.listForBooking(c, 6)).toEqual([]);
  }));

  test('purgeOlderThan deletes only messages sent before the cutoff, and reports how many', () => t(async c => {
    expect(await count(c, 'message')).toBe(4);
    expect(await messageRepo.purgeOlderThan(c, new Date('2026-10-11T09:00:00Z'))).toBe(0); // strictly before
    expect(await messageRepo.purgeOlderThan(c, new Date('2026-10-11T09:00:01Z'))).toBe(1);
    expect(await count(c, 'message')).toBe(3);
    expect(await messageRepo.purgeOlderThan(c, new Date('2026-10-11T09:00:01Z'))).toBe(0); // nothing left to delete
  }));

  test('the monthly purge: with the retention cutoff exactly one seeded message is older', () => t(async c => {
    const cutoff = new Date(); cutoff.setUTCMonth(cutoff.getUTCMonth() - 1); // CHAT_RETENTION_MONTHS = 1
    expect(await messageRepo.purgeOlderThan(c, cutoff)).toBe(1);
    expect((await messageRepo.listForBooking(c, 5))).toHaveLength(3); // the live chat is untouched
  }));
});

describe('ratings', () => {
  // A completed ride with a wallet booking (paid) and a cash booking (unpaid until confirmed).
  async function settled(c) {
    const wallet = await S.newUser(c, '3.00'), cash = await S.newUser(c, '3.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: wallet, plannedKm: 10 }, { passenger: cash, method: 'cash', plannedKm: 10 }], { rate: '0.100' });
    await completeRide(c, rideId, 'driver', '10.00', END);
    return { walletBooking: boarded[0].id, cashBooking: boarded[1].id, driver: LAYLA, wallet, cash };
  }

  test('a rating on a paid booking works once; a second rating affects 0 rows and changes nothing', async () => {
    await t(async c => {
      const s = await settled(c);
      expect(await ratingRepo.rateDriver(c, s.walletBooking, 5, 'Very smooth ride')).toBe(1);
      expect(await ratingRepo.rateDriver(c, s.walletBooking, 1, 'changed my mind')).toBe(0);
      expect(await S.bookingRow(c, s.walletBooking)).toMatchObject({ rating_for_driver: 5, review_for_driver: 'Very smooth ride' });
      expect(await ratingRepo.ratePassenger(c, s.walletBooking, 4)).toBe(1);
      expect(await ratingRepo.ratePassenger(c, s.walletBooking, 2)).toBe(0);
      expect(await S.bookingRow(c, s.walletBooking)).toMatchObject({ rating_for_passenger: 4, review_for_passenger: null });
      await clean(c);
    });
  });

  test('a rating before payment affects 0 rows; once the cash is confirmed by both, it works', () => t(async c => {
    const s = await settled(c);
    expect(await ratingRepo.rateDriver(c, s.cashBooking, 5)).toBe(0); // completed but unpaid
    expect(await ratingRepo.ratePassenger(c, s.cashBooking, 5)).toBe(0);
    await paymentRepo.confirmCashByPassenger(c, s.cashBooking, END);
    expect(await ratingRepo.rateDriver(c, s.cashBooking, 5)).toBe(0); // one confirmation is not payment
    await paymentRepo.confirmCashByDriver(c, s.cashBooking, END);
    expect(await ratingRepo.rateDriver(c, s.cashBooking, 5, 'Paid in cash')).toBe(1);
    expect(await ratingRepo.ratePassenger(c, s.cashBooking, 3)).toBe(1);
  }));

  test('the seeded bookings: only completed, paid and not yet rated ones can be rated', () => t(async c => {
    expect(await ratingRepo.rateDriver(c, 1, 3)).toBe(0); // already rated (5)
    expect(await ratingRepo.ratePassenger(c, 1, 3)).toBe(0); // already rated
    expect(await ratingRepo.rateDriver(c, 2, 3)).toBe(0); // driver rating exists (4)
    expect(await ratingRepo.ratePassenger(c, 2, 3)).toBe(1); // no passenger rating yet
    expect(await ratingRepo.rateDriver(c, 3, 3)).toBe(1); // paid, unrated
    expect(await ratingRepo.rateDriver(c, 14, 3)).toBe(0); // disputed
    expect(await ratingRepo.rateDriver(c, 15, 3)).toBe(0); // unpaid
    expect(await ratingRepo.rateDriver(c, 16, 3)).toBe(0); // defaulted
    expect(await ratingRepo.rateDriver(c, 5, 3)).toBe(0); // only accepted
    expect(await ratingRepo.rateDriver(c, 13, 3)).toBe(0); // no-show
    expect(await ratingRepo.rateDriver(c, 999999, 3)).toBe(0);
    await clean(c);
  }));

  test('a rating after Support marks a disputed booking paid', () => t(async c => {
    expect(await ratingRepo.rateDriver(c, 14, 5)).toBe(0);
    await paymentRepo.markPaid(c, 14);
    expect(await ratingRepo.rateDriver(c, 14, 5)).toBe(1);
    await clean(c);
  }));

  test('the rating must be a whole number from 1 to 5, and a review at most 500 characters', () => t(async c => {
    for (const bad of [0, 6, -1, 2.5, '4', null, NaN]) await expect(ratingRepo.rateDriver(c, 3, bad)).rejects.toThrow(RangeError);
    await expect(ratingRepo.ratePassenger(c, 2, 0)).rejects.toThrow(RangeError);
    await expect(ratingRepo.rateDriver(c, 3, 5, 'x'.repeat(501))).rejects.toThrow(RangeError);
    expect(await ratingRepo.rateDriver(c, 3, 5, 'x'.repeat(500))).toBe(1);
    expect((await S.bookingRow(c, 3)).rating_for_driver).toBe(5);
  }));

  test('new ratings show up in the driver\'s summary', () => t(async c => {
    const before = await ratingRepo.ratingSummary(c, 2); // Omar: nothing rated yet
    expect(before.asDriver).toEqual({ average: null, count: 0 });
    await ratingRepo.rateDriver(c, 3, 4); // booking 3 was on Omar's ride 2
    await ratingRepo.rateDriver(c, 14, 5).catch(() => {});
    expect((await ratingRepo.ratingSummary(c, 2)).asDriver).toEqual({ average: 4, count: 1 });
  }));
});

describe('support tickets', () => {
  test('create: an SOS is always high priority and may carry a location; other tickets are normal unless said otherwise', () => t(async c => {
    const sos = await ticketRepo.create(c, { userId: 3, rideId: 3, bookingId: 4, category: 'sos', priority: 'normal', description: 'Please help', location: [35.86, 32.003], now: NOW });
    expect(await ticketRepo.findById(c, sos)).toMatchObject({ category: 'sos', priority: 'high', status: 'open', location_wkt: 'POINT(35.86 32.003)', user_id: 3, ride_id: 3, booking_id: 4 });
    const normal = await ticketRepo.create(c, { userId: 3, category: 'payment_issue', description: 'Charged twice' });
    expect(await ticketRepo.findById(c, normal)).toMatchObject({ priority: 'normal', location_wkt: null, ride_id: null });
    const high = await ticketRepo.create(c, { userId: 3, category: 'ride_dispute', priority: 'high', description: 'Urgent', evidencePath: 'evidence/a.jpg' });
    expect(await ticketRepo.findById(c, high)).toMatchObject({ priority: 'high', evidence_path: 'evidence/a.jpg' });
    expect(await ticketRepo.findById(c, 999999)).toBeNull();
  }));

  test('a location on a non-SOS ticket, an unknown category, an empty description and an unknown user are refused', () => t(async c => {
    await expect(ticketRepo.create(c, { userId: 3, category: 'payment_issue', description: 'x', location: [35.9, 31.9] })).rejects.toMatchObject({ code: 'INVALID_STATE', constraint: 'chk_ticket_location' });
    await expect(ticketRepo.create(c, { userId: 3, category: 'complaint', description: 'x' })).rejects.toThrow(RangeError);
    await expect(ticketRepo.create(c, { userId: 3, category: 'sos', description: ' ' })).rejects.toThrow(RangeError);
    await expect(ticketRepo.create(c, { userId: 999999, category: 'sos', description: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
  }));

  test('the queue: SOS and high priority first, then oldest first; resolved and merged tickets are left out', () => t(async c => {
    const q = await ticketRepo.queue(c);
    expect(q.map(x => x.id)).toEqual([3, 1, 2, 4]); // seeded SOS (escalated) first, then 20 Oct, 16 Nov, 19 Nov
    expect(q[0]).toMatchObject({ category: 'sos', priority: 'high', status: 'escalated', full_name: 'Sara Khalil', phone: '+962791000003' });
    const newer = await ticketRepo.create(c, { userId: 4, category: 'sos', description: 'Another SOS', now: new Date('2040-01-01T00:00:00Z') });
    const newest = await ticketRepo.create(c, { userId: 4, category: 'payment_issue', description: 'later', now: new Date('2040-01-02T00:00:00Z') });
    expect((await ticketRepo.queue(c)).map(x => x.id)).toEqual([3, newer, 1, 2, 4, newest]); // every high-priority ticket before any normal one
  }));

  test('the queue can be narrowed to one status, and paged', () => t(async c => {
    expect((await ticketRepo.queue(c, { status: 'on_hold' })).map(x => x.id)).toEqual([4]);
    expect((await ticketRepo.queue(c, { status: 'resolved' })).map(x => x.id)).toEqual([5]);
    expect((await ticketRepo.queue(c, { status: 'merged' })).map(x => x.id)).toEqual([6]);
    expect((await ticketRepo.queue(c, { limit: 2 })).map(x => x.id)).toEqual([3, 1]);
    expect((await ticketRepo.queue(c, { limit: 2, offset: 2 })).map(x => x.id)).toEqual([2, 4]);
  }));

  test('setStatus moves a ticket between open, on_hold and escalated only', () => t(async c => {
    expect(await ticketRepo.setStatus(c, 1, 'on_hold')).toBe(1);
    expect(await ticketRepo.setStatus(c, 1, 'escalated')).toBe(1);
    expect(await ticketRepo.setStatus(c, 1, 'open')).toBe(1);
    expect((await ticketRepo.findById(c, 1)).status).toBe('open');
    expect(await ticketRepo.setStatus(c, 5, 'open')).toBe(0); // resolved tickets stay resolved
    expect(await ticketRepo.setStatus(c, 6, 'open')).toBe(0); // merged ones too
    expect(await ticketRepo.setStatus(c, 999999, 'open')).toBe(0);
    await expect(ticketRepo.setStatus(c, 1, 'resolved')).rejects.toThrow(RangeError);
    await expect(ticketRepo.setStatus(c, 1, 'merged')).rejects.toThrow(RangeError);
  }));

  test('merge: a duplicate points at another ticket and leaves the queue', () => t(async c => {
    const dup = await ticketRepo.create(c, { userId: 4, bookingId: 14, category: 'cash_dispute', description: 'Same again' });
    expect(await ticketRepo.merge(c, dup, 2)).toBe(1);
    expect(await ticketRepo.findById(c, dup)).toMatchObject({ status: 'merged', merged_into_id: 2 });
    expect((await ticketRepo.queue(c)).map(x => x.id)).not.toContain(dup);
    expect(await ticketRepo.merge(c, dup, 1)).toBe(0); // already merged
  }));

  test('a self-merge gives IMMUTABLE', () => t(async c => {
    await expect(ticketRepo.merge(c, 1, 1)).rejects.toMatchObject({ code: 'IMMUTABLE', errno: 1644 });
    expect((await ticketRepo.findById(c, 1)).status).toBe('open');
  }));

  test('merging into a merged, missing or unrelated-state ticket, or merging a resolved ticket, affects 0 rows', () => t(async c => {
    const a = await ticketRepo.create(c, { userId: 3, category: 'payment_issue', description: 'a' });
    expect(await ticketRepo.merge(c, a, 6)).toBe(0); // ticket 6 is itself merged
    expect(await ticketRepo.merge(c, a, 999999)).toBe(0);
    expect(await ticketRepo.merge(c, 5, 2)).toBe(0); // 5 is resolved
    expect(await ticketRepo.merge(c, 6, 2)).toBe(0); // 6 is already merged
    expect(await ticketRepo.merge(c, a, 5)).toBe(1); // merging INTO a resolved ticket is allowed
    expect((await ticketRepo.findById(c, a)).merged_into_id).toBe(5);
  }));

  test('resolve needs a resolution and records the admin; it works once', () => t(async c => {
    await expect(ticketRepo.resolve(c, 1, SUPPORT, '')).rejects.toThrow(RangeError);
    expect(await ticketRepo.resolve(c, 1, SUPPORT, 'Checked the GPS log; the fare is correct.')).toBe(1);
    expect(await ticketRepo.findById(c, 1)).toMatchObject({ status: 'resolved', resolved_by: SUPPORT, resolution: 'Checked the GPS log; the fare is correct.' });
    expect(await ticketRepo.resolve(c, 1, SUPPORT, 'again')).toBe(0);
    expect(await ticketRepo.resolve(c, 6, SUPPORT, 'x')).toBe(0); // merged
    expect(await ticketRepo.resolve(c, 999999, SUPPORT, 'x')).toBe(0);
    await expect(ticketRepo.resolve(c, 2, 999999, 'unknown admin')).rejects.toMatchObject({ code: 'NOT_FOUND_REF' });
    expect((await ticketRepo.findById(c, 2)).status).toBe('open');
  }));

  test('addSystemReviewNote creates the ticket when there is none, appends to an open one, and skips resolved ones', () => t(async c => {
    const created = await ticketRepo.addSystemReviewNote(c, { rideId: 4, driverId: LAYLA, line: 'GPS_FALLBACK booking 5: km_at_dropoff missing, charged by planned_km', now: NOW });
    expect(await ticketRepo.findById(c, created)).toMatchObject({ category: 'system_review', priority: 'normal', status: 'open', user_id: LAYLA, ride_id: 4 });
    expect(await ticketRepo.addSystemReviewNote(c, { rideId: 4, driverId: LAYLA, line: 'second line' })).toBe(created);
    expect((await ticketRepo.findById(c, created)).description).toBe('GPS_FALLBACK booking 5: km_at_dropoff missing, charged by planned_km\nsecond line');
    await ticketRepo.resolve(c, created, SUPPORT, 'done');
    const next = await ticketRepo.addSystemReviewNote(c, { rideId: 4, driverId: LAYLA, line: 'third line' });
    expect(next).not.toBe(created);
    expect(await ticketRepo.addSystemReviewNote(c, { rideId: 2, driverId: 2, line: 'x' })).toBe(1); // the seeded open ticket on ride 2
    expect((await ticketRepo.findById(c, 1)).description.split('\n')).toHaveLength(2);
  }));
});

describe('no-show dispute window (48 hours)', () => {
  test('the seeded no-show (booking 13, forfeit marked 16 minutes ago) can be disputed now, and until exactly 48 hours after the forfeit', () => t(async c => {
    const [[row]] = await c.query("SELECT created_at FROM wallet_transaction WHERE booking_id = 13 AND type = 'deposit_forfeit' ORDER BY id LIMIT 1");
    const markedAt = new Date(row.created_at);
    expect(await ticketRepo.noShowDisputeAllowed(c, 13, new Date())).toBe(true);
    expect(await ticketRepo.noShowDisputeAllowed(c, 13, at(markedAt, 48 * HOUR))).toBe(true); // exactly 48 h
    expect(await ticketRepo.noShowDisputeAllowed(c, 13, at(markedAt, 48 * HOUR + 1000))).toBe(false);
    expect(await ticketRepo.noShowDisputeAllowed(c, 13, at(markedAt, -HOUR))).toBe(true);
  }));

  test('without a forfeit row the no-show time is arrival + 10 minutes', () => t(async c => {
    const ride = await S.newRide(c, { seats: 3 });
    const a = await S.acceptPassenger(c, ride, { plannedKm: 10 }); // arrived at DEP - 5 min
    expect(await ticketRepo.noShowDisputeAllowed(c, a.id, NOW)).toBe(false); // not a no-show yet
    await rideRepo.start(c, ride, DEP);
    expect(await bookingRepo.markNoShow(c, a.id, at(DEP, 6 * MIN))).toBe(1);
    const noShowAt = at(DEP, 5 * MIN); // arrival + 10 minutes
    expect(await ticketRepo.noShowDisputeAllowed(c, a.id, at(noShowAt, 48 * HOUR))).toBe(true);
    expect(await ticketRepo.noShowDisputeAllowed(c, a.id, at(noShowAt, 48 * HOUR + 1000))).toBe(false);
  }));

  test('the window starts at the deposit forfeit when there is one', () => t(async c => {
    const ride = await S.newRide(c, { seats: 3 });
    const a = await S.acceptPassenger(c, ride, { plannedKm: 10 });
    await rideRepo.start(c, ride, DEP);
    await bookingRepo.markNoShow(c, a.id, at(DEP, 6 * MIN));
    const forfeitAt = at(DEP, 3 * HOUR);
    await walletRepo.forfeitDeposit(c, { passengerId: a.passenger, driverId: LAYLA, bookingId: a.id, now: forfeitAt });
    expect(await ticketRepo.noShowDisputeAllowed(c, a.id, at(forfeitAt, 48 * HOUR))).toBe(true);
    expect(await ticketRepo.noShowDisputeAllowed(c, a.id, at(forfeitAt, 48 * HOUR + 1000))).toBe(false);
    await clean(c);
  }));

  test('only a no-show booking can be disputed: not on-board, completed, pending or unknown ones', () => t(async c => {
    for (const id of [4, 1, 5, 6, 9, 14, 999999]) expect(await ticketRepo.noShowDisputeAllowed(c, id, new Date())).toBe(false);
  }));
});
