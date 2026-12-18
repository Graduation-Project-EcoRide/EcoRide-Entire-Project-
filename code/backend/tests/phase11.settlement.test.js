// Phase 11: ending rides, fares, payments, cash disputes and defaults. Scenarios end by running checks.sql on the same connection.
const path = require('path');
const { spawnSync } = require('child_process');
const config = require('../src/config');
const { createPool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/tx');
const rideRepo = require('../src/db/rideRepo');
const bookingRepo = require('../src/db/bookingRepo');
const paymentRepo = require('../src/db/paymentRepo');
const walletRepo = require('../src/db/walletRepo');
const ticketRepo = require('../src/db/ticketRepo');
const settingRepo = require('../src/db/settingRepo');
const { completeRide, dropOffRider, CompletionError } = require('../src/services/completion');
const { disputeCash, defaultBooking, payWalletBooking } = require('../src/services/payments');
const S = require('./helpers/scenario');
const { LAYLA, OMAR, FINANCE, SUPPORT, DEP, NOW, at, MIN, HOUR } = S;

const pool = createPool(config.db.testName);
// The race test commits rows (the ledger cannot be deleted), so the test database is rebuilt when this file finishes.
afterAll(async () => {
  await pool.end();
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'reset-db.js'), 'ecoride_test', '--seed'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
  if (r.status !== 0) throw new Error('could not restore ecoride_test: ' + r.stderr);
});

async function t(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); await c.query("SET time_zone = '+00:00'"); return await fn(c); } finally { await c.rollback(); c.release(); }
}
const clean = c => S.checksClean(c, expect);
const END = at(DEP, 45 * MIN);
const money = (c, id) => S.bal(c, id);
const note = async (c, rideId) => (await c.query("SELECT id, description, status, user_id FROM support_ticket WHERE ride_id = ? AND category = 'system_review'", [rideId]))[0];

describe('completeRide: the document example end to end (FR21)', () => {
  test('A pays 0.85, B (dropped off earlier) pays 0.35, the driver gets both and pays the commission once', () => t(async c => {
    const A = await S.newUser(c), B = await S.newUser(c);
    const { rideId, boarded } = await S.rideInProgress(c, [
      { passenger: A, plannedKm: 20, kmAtPickup: '0.00' }, { passenger: B, plannedKm: 10, kmAtPickup: '5.00' }], { rate: '0.100' });
    const [a, b] = boarded;
    const driverBefore = await money(c, LAYLA);

    const early = await dropOffRider(c, { bookingId: b.id, kmAtDropoff: '15.00', now: at(DEP, 25 * MIN) }); // B leaves at km 15 while A is still riding
    expect(early).toEqual({ fareCents: 35, fallback: false, paid: true });
    expect(await S.bookingRow(c, b.id)).toMatchObject({ status: 'completed', km_at_pickup: '5.00', km_at_dropoff: '15.00', fare: '0.35', payment_status: 'paid' });

    const done = await completeRide(c, rideId, 'driver', '20.00', END);
    expect(done).toMatchObject({ rideId, actualKm: 20, routeLengthUsed: false, commissionCents: 10, noteTicketId: null, leftoverAcceptedIds: [] });
    expect(done.fares).toEqual([{ bookingId: a.id, fareCents: 85, fallback: false, paid: true }]);

    expect(await S.bookingRow(c, a.id)).toMatchObject({ status: 'completed', km_at_dropoff: '20.00', fare: '0.85', payment_status: 'paid', completed_at: END });
    expect(await rideRepo.findById(c, rideId)).toMatchObject({ status: 'completed', ended_by: 'driver', actual_km: '20.00', ended_at: END });
    // passengers paid their fares and have no hold left; the driver received both fares and paid the commission
    expect(await money(c, A)).toEqual({ w: '4.15', h: '0.00' });
    expect(await money(c, B)).toEqual({ w: '4.65', h: '0.00' });
    expect((await money(c, LAYLA)).w).toBe((Number(driverBefore.w) + 0.85 + 0.35 - 0.10).toFixed(2));
    expect(await S.ledger(c, "ride_id = ? AND type = 'commission'", [rideId])).toEqual([{ user_id: LAYLA, type: 'commission', amount: '-0.10', status: 'completed' }]);
    expect(await S.ledger(c, "ride_id = ? AND type = 'fare'", [rideId])).toHaveLength(4); // two pairs
    await clean(c);
  }));
});

describe('completeRide: distance and the support note (O5)', () => {
  test('a driver End Ride gives riders still on board km_at_dropoff = the actual distance', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10, kmAtPickup: '2.00' }], { rate: '0.100' });
    const done = await completeRide(c, rideId, 'driver', '12.00', END);
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ km_at_pickup: '2.00', km_at_dropoff: '12.00', fare: '0.50' });
    expect(done.fares[0]).toMatchObject({ fareCents: 50, fallback: false });
    expect(await note(c, rideId)).toEqual([]); // nothing to tell Support
    await clean(c);
  }));

  test('a system end leaves km_at_dropoff NULL, charges planned_km, flags the rider and writes the GPS_FALLBACK note', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10, kmAtPickup: '0.00' }], { rate: '0.100' });
    const done = await completeRide(c, rideId, 'system', '10.00', END);
    const b = await S.bookingRow(c, boarded[0].id);
    expect(b).toMatchObject({ status: 'completed', km_at_dropoff: null, fare: '0.50', payment_status: 'paid' }); // NULL stays NULL
    expect(done.fares[0]).toMatchObject({ fareCents: 50, fallback: true });
    expect(await rideRepo.findById(c, rideId)).toMatchObject({ status: 'completed', ended_by: 'system' });
    const tickets = await note(c, rideId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ status: 'open', user_id: LAYLA, id: done.noteTicketId });
    expect(tickets[0].description).toBe(`GPS_FALLBACK booking ${boarded[0].id}: km_at_dropoff missing, charged by planned_km`);
    await clean(c);
  }));

  test('the note is appended to the ride\'s existing open system_review ticket, not a second ticket', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10 }, { plannedKm: 10 }], { rate: '0.100', seats: 3 });
    const existing = await ticketRepo.create(c, { userId: LAYLA, rideId, category: 'system_review', description: 'Driver stopped answering.', now: NOW });
    const done = await completeRide(c, rideId, 'system', '10.00', END);
    const tickets = await note(c, rideId);
    expect(tickets).toHaveLength(1);
    expect(done.noteTicketId).toBe(existing);
    expect(tickets[0].description.split('\n')).toEqual([
      'Driver stopped answering.',
      `GPS_FALLBACK booking ${boarded[0].id}: km_at_dropoff missing, charged by planned_km`,
      `GPS_FALLBACK booking ${boarded[1].id}: km_at_dropoff missing, charged by planned_km`]);
  }));

  test('a resolved system_review ticket is not reused: a new one is opened', () => t(async c => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 10 }], { rate: '0.100' });
    const old = await ticketRepo.create(c, { userId: LAYLA, rideId, category: 'system_review', description: 'old', now: NOW });
    await ticketRepo.resolve(c, old, SUPPORT, 'checked');
    const done = await completeRide(c, rideId, 'system', '10.00', END);
    expect(done.noteTicketId).not.toBe(old);
    expect((await note(c, rideId))).toHaveLength(2);
  }));

  test('no actual distance given: the route length ST_Length(route)/1000 is stored and noted', () => t(async c => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 5 }], { rate: '0.100' });
    const [[expected]] = await c.query('SELECT ROUND(ST_Length(route) / 1000, 2) AS km FROM ride WHERE id = ?', [rideId]);
    const done = await completeRide(c, rideId, 'driver', null, END);
    expect(done.routeLengthUsed).toBe(true);
    expect(done.actualKm).toBe(Number(expected.km));
    expect((await rideRepo.findById(c, rideId)).actual_km).toBe(Number(expected.km).toFixed(2));
    expect(expected.km).toBeGreaterThan(5); // about 6.5 km of road geometry
    const tickets = await note(c, rideId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0].description).toBe(`ROUTE_LENGTH_USED ride ${rideId}: actual_km missing, route length ${Number(expected.km).toFixed(2)} km used`);
    await clean(c);
  }));

  test('a distance already recorded by the GPS is used when none is passed, with no note', () => t(async c => {
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 5 }], { rate: '0.100' });
    await rideRepo.updateActualKm(c, rideId, '7.25');
    const done = await completeRide(c, rideId, 'driver', undefined, END);
    expect(done).toMatchObject({ actualKm: 7.25, routeLengthUsed: false });
    expect(await note(c, rideId)).toEqual([]);
    expect((await rideRepo.findById(c, rideId)).actual_km).toBe('7.25');
  }));

  test('a missing distance and a fallback rider give both notes, in one ticket', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 5 }], { rate: '0.100' });
    await completeRide(c, rideId, 'system', null, END);
    const [ticket] = await note(c, rideId);
    const lines = ticket.description.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(`GPS_FALLBACK booking ${boarded[0].id}: km_at_dropoff missing, charged by planned_km`);
    expect(lines[1]).toMatch(/^ROUTE_LENGTH_USED ride \d+: actual_km missing, route length [\d.]+ km used$/);
  }));

  test('a rider with no boarding reading is charged by planned_km and the note names what is missing', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10 }], { rate: '0.100' });
    await c.query('UPDATE booking SET km_at_pickup = NULL WHERE id = ?', [boarded[0].id]);
    const done = await completeRide(c, rideId, 'driver', '10.00', END);
    expect(done.fares[0]).toMatchObject({ fareCents: 50, fallback: true });
    expect((await note(c, rideId))[0].description).toContain('km_at_pickup missing');
  }));
});

describe('completeRide: payment and commission', () => {
  test('a wallet passenger who cannot cover the fare stays unpaid with the deposit held; the commission is still charged', () => t(async c => {
    const poor = await S.newUser(c, '1.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: poor, plannedKm: 50, kmAtPickup: '0.00' }], { rate: '0.050' });
    const done = await completeRide(c, rideId, 'driver', '50.00', END); // fare 1.25 > wallet 1.00
    expect(done.fares[0]).toEqual({ bookingId: boarded[0].id, fareCents: 125, fallback: false, paid: false });
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ status: 'completed', fare: '1.25', payment_status: 'unpaid' });
    expect(await money(c, poor)).toEqual({ w: '1.00', h: '1.00' });
    expect(done.commissionCents).toBe(10);
    await clean(c);
    // later the passenger tops up and pays
    const top = await walletRepo.submitTopup(c, { userId: poor, amountCents: 500, cliqReference: S.ref(), cliqTransferAt: NOW, proofPath: 'p' });
    await walletRepo.approveTopup(c, top, FINANCE);
    expect(await payWalletBooking(c, { bookingId: boarded[0].id, now: END })).toEqual({ paid: true });
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ payment_status: 'paid' });
    expect(await money(c, poor)).toEqual({ w: '4.75', h: '0.00' });
    expect(await payWalletBooking(c, { bookingId: boarded[0].id, now: END })).toBeNull(); // already paid
    await clean(c);
  }));

  test('a cash passenger stays unpaid with the deposit held until the confirmations', () => t(async c => {
    const p = await S.newUser(c, '3.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: p, method: 'cash', plannedKm: 10 }], { rate: '0.100' });
    const done = await completeRide(c, rideId, 'driver', '10.00', END);
    expect(done.fares[0]).toMatchObject({ fareCents: 50, paid: false });
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ payment_method: 'cash', payment_status: 'unpaid', fare: '0.50' });
    expect(await money(c, p)).toEqual({ w: '3.00', h: '1.00' });
    expect(await S.ledger(c, 'booking_id = ?', [boarded[0].id])).toEqual([]); // no money moved in the wallet
    await clean(c);
  }));

  test('the commission is charged once, from the current setting, and not when nobody completed', () => t(async c => {
    await settingRepo.update(c, 'commission_per_ride', '0.12');
    const { rideId } = await S.rideInProgress(c, [{ plannedKm: 20 }], { rate: '0.100' }); // a fare of 1.00: 20% is above the setting
    expect((await completeRide(c, rideId, 'driver', '20.00', END)).commissionCents).toBe(12);
    await expect(completeRide(c, rideId, 'driver', '20.00', END)).rejects.toMatchObject({ code: 'NOT_IN_PROGRESS' });
    expect(await S.ledger(c, "ride_id = ? AND type = 'commission'", [rideId])).toHaveLength(1);

    const empty = await S.newRide(c); // a ride nobody boarded
    await c.query("UPDATE ride SET status = 'in_progress', started_at = ? WHERE id = ?", [DEP, empty]);
    const done = await completeRide(c, empty, 'driver', '3.00', END);
    expect(done).toMatchObject({ fares: [], commissionCents: null, noteTicketId: null });
    expect(await S.ledger(c, 'ride_id = ?', [empty])).toEqual([]);
    expect((await rideRepo.findById(c, empty)).status).toBe('completed');
    await clean(c);
  }));

  test('accepted passengers who never boarded are reported, not changed (their deposit is for the service to settle)', () => t(async c => {
    await require('../src/db/settingRepo').update(c, 'rate_per_km_electric', '0.100');
    const rideId = await S.newRide(c, { seats: 3 });
    const present = await S.acceptPassenger(c, rideId, { plannedKm: 10 });
    const absent = await S.newUser(c);
    const absentBooking = (await S.acceptPassenger(c, rideId, { passenger: absent, plannedKm: 10, arrive: false })).id; // accepted, never turns up
    expect(await rideRepo.start(c, rideId, DEP)).toBe(1);
    await S.board(c, present.id);
    const done = await completeRide(c, rideId, 'driver', '10.00', END);
    expect(done.leftoverAcceptedIds).toEqual([absentBooking]);
    expect((await S.bookingRow(c, absentBooking)).status).toBe('accepted');
    expect(await money(c, absent)).toEqual({ w: '5.00', h: '1.00' }); // untouched
  }));

  test('completing a ride that is not in progress, or does not exist, changes nothing', () => t(async c => {
    const ride = await S.newRide(c);
    await expect(completeRide(c, ride, 'driver', '5.00', END)).rejects.toMatchObject({ name: 'CompletionError', code: 'NOT_IN_PROGRESS' });
    await expect(completeRide(c, 999999, 'driver', '5.00', END)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(completeRide(c, ride, 'robot', '5.00', END)).rejects.toThrow(RangeError);
    expect((await rideRepo.findById(c, ride)).status).toBe('available');
    await expect(dropOffRider(c, { bookingId: 5, now: END })).rejects.toMatchObject({ code: 'NOT_IN_PROGRESS' }); // seeded booking 5 is on a ride that has not started
    await expect(dropOffRider(c, { bookingId: 999999, now: END })).resolves.toBeNull();
  }));

  test('an early drop-off by a wallet passenger who cannot pay stays unpaid, and a GPS gap is noted', () => t(async c => {
    const poor = await S.newUser(c, '1.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: poor, plannedKm: 50, kmAtPickup: '0.00' }], { rate: '0.050' });
    const res = await dropOffRider(c, { bookingId: boarded[0].id, kmAtDropoff: null, now: at(DEP, 30 * MIN) }); // no dropoff reading
    expect(res).toEqual({ fareCents: 125, fallback: true, paid: false });
    expect((await note(c, rideId))[0].description).toContain(`GPS_FALLBACK booking ${boarded[0].id}: km_at_dropoff missing`);
    expect(await S.bookingRow(c, boarded[0].id)).toMatchObject({ status: 'completed', payment_status: 'unpaid', km_at_dropoff: null });
  }));

  test('dropOffRider on a ride that is not in progress throws', () => t(async c => {
    const { rideId, boarded } = await S.rideInProgress(c, [{ plannedKm: 10 }], { rate: '0.100' });
    await completeRide(c, rideId, 'driver', '10.00', END);
    await expect(dropOffRider(c, { bookingId: boarded[0].id, now: END })).rejects.toBeInstanceOf(CompletionError);
  }));
});

describe('payment method', () => {
  test('can change until the booking is paid; switching to wallet clears the cash confirmations', () => t(async c => {
    const p = await S.newUser(c, '3.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: p, method: 'cash', plannedKm: 10 }], { rate: '0.100' });
    await completeRide(c, rideId, 'driver', '10.00', END);
    const id = boarded[0].id;
    expect((await paymentRepo.confirmCashByPassenger(c, id, END)).changed).toBe(1);
    expect(await paymentRepo.changePaymentMethod(c, id, 'wallet')).toBe(1);
    expect(await S.bookingRow(c, id)).toMatchObject({ payment_method: 'wallet', passenger_cash_confirmed_at: null, driver_cash_confirmed_at: null });
    expect(await payWalletBooking(c, { bookingId: id, now: END })).toEqual({ paid: true });
    expect(await paymentRepo.changePaymentMethod(c, id, 'cash')).toBe(0); // paid: locked
    await clean(c);
  }));

  test('allowed while pending or accepted, not after cancel, rejection or no-show; unknown methods are refused', () => t(async c => {
    const ride = await S.newRide(c);
    const p = await S.newUser(c);
    await walletRepo.hold(c, p, walletRepo.DEPOSIT_CENTS);
    const id = await bookingRepo.createPending(c, { rideId: ride, passengerId: p, pickup: S.place('a', S.PICKUP), dropoff: S.place('b', S.DROPOFF), plannedKm: 5, paymentMethod: 'wallet', now: NOW });
    expect(await paymentRepo.changePaymentMethod(c, id, 'cash')).toBe(1);
    await bookingRepo.accept(c, id, NOW);
    expect(await paymentRepo.changePaymentMethod(c, id, 'wallet')).toBe(1);
    await bookingRepo.cancelAccepted(c, id, 'passenger', 'x', at(NOW, MIN));
    expect(await paymentRepo.changePaymentMethod(c, id, 'cash')).toBe(0);
    expect(await paymentRepo.changePaymentMethod(c, 12, 'cash')).toBe(0); // seeded rejected booking
    expect(await paymentRepo.changePaymentMethod(c, 13, 'cash')).toBe(0); // seeded no-show
    await expect(paymentRepo.changePaymentMethod(c, id, 'bitcoin')).rejects.toThrow(RangeError);
  }));

  test('cash booking back to cash again keeps its confirmations; seeded paid and disputed bookings cannot change', () => t(async c => {
    expect(await paymentRepo.changePaymentMethod(c, 1, 'cash')).toBe(0); // paid
    expect(await paymentRepo.changePaymentMethod(c, 14, 'wallet')).toBe(0); // disputed
    expect(await paymentRepo.changePaymentMethod(c, 16, 'wallet')).toBe(0); // defaulted
    expect(await paymentRepo.changePaymentMethod(c, 15, 'cash')).toBe(1); // unpaid wallet booking
    expect(await S.bookingRow(c, 15)).toMatchObject({ payment_method: 'cash', payment_status: 'unpaid' });
  }));
});

describe('cash: confirmations, dispute, Support decision', () => {
  async function cashRide(c, funds = '3.00') {
    const p = await S.newUser(c, funds);
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: p, method: 'cash', plannedKm: 10 }], { rate: '0.100' });
    await completeRide(c, rideId, 'driver', '10.00', END);
    return { p, rideId, id: boarded[0].id };
  }

  test('both confirm: the booking is paid and the deposit is released (either order)', () => t(async c => {
    const one = await cashRide(c), two = await cashRide(c);
    expect(await paymentRepo.confirmCashByPassenger(c, one.id, at(END, MIN))).toEqual({ changed: 1, paid: false });
    expect(await money(c, one.p)).toEqual({ w: '3.00', h: '1.00' });
    expect(await paymentRepo.confirmCashByDriver(c, one.id, at(END, 2 * MIN))).toEqual({ changed: 1, paid: true });
    expect(await S.bookingRow(c, one.id)).toMatchObject({ payment_status: 'paid', passenger_cash_confirmed_at: at(END, MIN), driver_cash_confirmed_at: at(END, 2 * MIN) });
    expect(await money(c, one.p)).toEqual({ w: '3.00', h: '0.00' });
    expect(await paymentRepo.confirmCashByDriver(c, two.id, END)).toEqual({ changed: 1, paid: false });
    expect(await paymentRepo.confirmCashByPassenger(c, two.id, END)).toEqual({ changed: 1, paid: true });
    await clean(c);
  }));

  test('a confirmation works once, and only for completed, unpaid cash bookings', () => t(async c => {
    const { id } = await cashRide(c);
    expect(await paymentRepo.confirmCashByPassenger(c, id, END)).toMatchObject({ changed: 1 });
    expect(await paymentRepo.confirmCashByPassenger(c, id, at(END, MIN))).toEqual({ changed: 0, paid: false });
    expect((await S.bookingRow(c, id)).passenger_cash_confirmed_at).toEqual(END);
    expect(await paymentRepo.confirmCashByDriver(c, 5, END)).toEqual({ changed: 0, paid: false }); // seeded accepted booking
    expect(await paymentRepo.confirmCashByPassenger(c, 1, END)).toEqual({ changed: 0, paid: false }); // seeded wallet booking, paid
    expect(await paymentRepo.confirmCashByDriver(c, 16, END)).toEqual({ changed: 0, paid: false }); // seeded defaulted cash booking
    expect(await paymentRepo.confirmCashByDriver(c, 999999, END)).toEqual({ changed: 0, paid: false });
  }));

  test('only the passenger confirmed: disputed, a cash_dispute ticket is opened, and the deposit stays held (D11)', () => t(async c => {
    const { p, id } = await cashRide(c);
    expect(await paymentRepo.markDisputed(c, id)).toBe(0); // nobody confirmed yet
    await paymentRepo.confirmCashByPassenger(c, id, END);
    const res = await disputeCash(c, { bookingId: id, now: at(END, HOUR) });
    expect(res).toEqual({ disputed: true, ticketId: expect.any(Number) });
    expect(await S.bookingRow(c, id)).toMatchObject({ payment_status: 'disputed' });
    expect(await ticketRepo.findById(c, res.ticketId)).toMatchObject({ category: 'cash_dispute', priority: 'normal', status: 'open', user_id: p, booking_id: id });
    expect(await money(c, p)).toEqual({ w: '3.00', h: '1.00' });
    expect(await disputeCash(c, { bookingId: id, now: END })).toEqual({ disputed: false, ticketId: null }); // only once, no second ticket
    expect((await c.query("SELECT COUNT(*) AS n FROM support_ticket WHERE booking_id = ? AND category = 'cash_dispute'", [id]))[0][0].n).toBe(1);
    await clean(c);
  }));

  test('a driver who confirmed first cannot be disputed against; nothing to dispute on other bookings', () => t(async c => {
    const { id } = await cashRide(c);
    await paymentRepo.confirmCashByDriver(c, id, END);
    expect(await disputeCash(c, { bookingId: id, now: END })).toEqual({ disputed: false, ticketId: null });
    expect(await disputeCash(c, { bookingId: 1, now: END })).toEqual({ disputed: false, ticketId: null });
    expect(await disputeCash(c, { bookingId: 999999, now: END })).toEqual({ disputed: false, ticketId: null });
  }));

  test('Support decides a disputed booking was paid: paid, deposit released (the seeded dispute, booking 14)', () => t(async c => {
    expect(await money(c, 4)).toEqual({ w: '16.30', h: '3.00' });
    expect(await paymentRepo.markPaid(c, 14)).toBe(1);
    expect(await S.bookingRow(c, 14)).toMatchObject({ payment_status: 'paid' });
    expect(await money(c, 4)).toEqual({ w: '16.30', h: '2.00' });
    expect(await paymentRepo.markPaid(c, 14)).toBe(0); // once
    expect(await paymentRepo.markPaid(c, 1)).toBe(0); // a wallet booking cannot be marked paid by hand
    expect(await paymentRepo.markPaid(c, 16)).toBe(0); // defaulted
    await clean(c);
  }));

  test('Support decides it was not paid: the disputed booking defaults, deposit forfeited, fare - D charged to the passenger', () => t(async c => {
    const { p, id } = await cashRide(c, '2.00');
    await paymentRepo.confirmCashByPassenger(c, id, END);
    await disputeCash(c, { bookingId: id, now: END });
    const res = await defaultBooking(c, { bookingId: id, now: at(END, 2 * HOUR) });
    expect(res).toEqual({ debtCents: 0 }); // fare 0.50 is covered by the 1.00 deposit
    expect(await S.bookingRow(c, id)).toMatchObject({ payment_status: 'defaulted' });
    expect(await money(c, p)).toEqual({ w: '1.00', h: '0.00' });
    expect(await S.ledger(c, "booking_id = ? AND type = 'deposit_forfeit'", [id])).toHaveLength(2);
    expect(await defaultBooking(c, { bookingId: id, now: END })).toBeNull(); // once
    await clean(c);
  }));

  test('24 hours unpaid: a booking with a fare above the deposit defaults with debt, and the next top-up pays the driver', () => t(async c => {
    const p = await S.newUser(c, '1.00');
    const { rideId, boarded } = await S.rideInProgress(c, [{ passenger: p, method: 'cash', plannedKm: 96, kmAtPickup: '0.00' }], { rate: '0.050', driver: OMAR });
    await completeRide(c, rideId, 'driver', '96.00', END); // fare 2.40
    const omarBefore = await money(c, OMAR);
    expect(await defaultBooking(c, { bookingId: boarded[0].id, now: at(END, 24 * HOUR) })).toEqual({ debtCents: 140 });
    expect(await money(c, p)).toEqual({ w: '-1.40', h: '0.00' });
    expect((await money(c, OMAR)).w).toBe((Number(omarBefore.w) + 1.00).toFixed(2)); // only the deposit so far
    await clean(c);
    const top = await walletRepo.submitTopup(c, { userId: p, amountCents: 200, cliqReference: S.ref(), cliqTransferAt: NOW, proofPath: 'p' });
    const res = await walletRepo.approveTopup(c, top, FINANCE);
    expect(res.recovered).toEqual([{ bookingId: boarded[0].id, driverId: OMAR, cents: 140 }]);
    expect(await money(c, p)).toEqual({ w: '0.60', h: '0.00' });
    await clean(c);
  }));

  test('an unpaid wallet booking can also default; paid and unknown bookings cannot', () => t(async c => {
    expect(await defaultBooking(c, { bookingId: 15, now: END })).toEqual({ debtCents: 45 }); // seeded unpaid, fare 1.45
    expect(await S.bookingRow(c, 15)).toMatchObject({ payment_status: 'defaulted' });
    expect(await defaultBooking(c, { bookingId: 1, now: END })).toBeNull();
    expect(await defaultBooking(c, { bookingId: 999999, now: END })).toBeNull();
    await clean(c);
  }));

  test('markDefaulted only moves unpaid or disputed bookings', () => t(async c => {
    expect(await paymentRepo.markDefaulted(c, 1)).toBe(0); // paid
    expect(await paymentRepo.markDefaulted(c, 16)).toBe(0); // already defaulted
    expect(await paymentRepo.markDefaulted(c, 5)).toBe(0); // accepted, not completed
    expect(await paymentRepo.markDefaulted(c, 14)).toBe(1); // disputed
  }));
});

describe('the commission cap (F56)', () => {
  test('a short ride pays at most 20% of its fares as commission; the driver keeps the rest', () => t(async c => {
    const p = await S.newUser(c, '3.00');
    const { rideId } = await S.rideInProgress(c, [{ passenger: p, plannedKm: 6 }], { rate: '0.025' });
    const before = Number((await money(c, LAYLA)).w);
    const done = await completeRide(c, rideId, 'driver', '6.00', END);
    expect(done.fares[0].fareCents).toBe(10); // 6 km x 0.025 / 2 = 7.5 c, a half rounds up to 0.10
    expect(done.commissionCents).toBe(2); // 20% of 0.10, not the 0.10 setting
    expect(Number((await money(c, LAYLA)).w)).toBeCloseTo(before + 0.10 - 0.02, 2);
    await clean(c);
  }));
});

describe('concurrency: a ride is completed once', () => {
  test('3 parallel completions of the same ride: exactly 1 succeeds, fares and commission are charged once', async () => {
    const created = { users: [], rideId: null };
    const mk = async (balance) => {
      const [r] = await pool.query("INSERT INTO `user` (full_name, phone, password_hash, status, wallet_balance, held_balance) VALUES ('Parallel', ?, ?, 'active', ?, 1.00)", [S.phone(), 'x'.repeat(60), balance]);
      created.users.push(r.insertId); return r.insertId;
    };
    const rideId = await rideRepo.create(pool, { driverId: LAYLA, start: S.place('A', S.PICKUP), end: S.place('B', S.DROPOFF), routeCoords: S.ROUTE, stops: [], departureAt: new Date('2032-06-01T10:00:00Z'), estDurationMin: 30, seats: 2 });
    const p = await mk('5.00');
    // committed on-board booking, inserted directly
    const [b] = await pool.query(
      `INSERT INTO booking (ride_id, passenger_id, pickup_address, pickup_point, dropoff_address, dropoff_point, planned_km, payment_method, status, accepted_at, arrived_at, km_at_pickup)
       VALUES (?, ?, 'p', ST_GeomFromText('POINT(35.9066 31.964)', 4326, 'axis-order=long-lat'), 'd', ST_GeomFromText('POINT(35.873 32.014)', 4326, 'axis-order=long-lat'), 10, 'wallet', 'on_board', ?, ?, 0.00)`,
      [rideId, p, NOW, NOW]);
    await pool.query("UPDATE ride SET status = 'in_progress', started_at = ?, seats_available = 1 WHERE id = ?", [new Date('2032-06-01T10:00:00Z'), rideId]);
    try {
      const results = await Promise.allSettled([1, 2, 3].map(() => withTransaction(pool, c => completeRide(c, rideId, 'driver', '10.00', new Date('2032-06-01T11:00:00Z')))));
      const ok = results.filter(r => r.status === 'fulfilled');
      const failed = results.filter(r => r.status === 'rejected');
      expect(ok).toHaveLength(1);
      expect(failed.every(r => r.reason instanceof CompletionError && r.reason.code === 'NOT_IN_PROGRESS')).toBe(true);
      const [[counts]] = await pool.query("SELECT (SELECT COUNT(*) FROM wallet_transaction WHERE booking_id = ? AND type = 'fare') AS fares, (SELECT COUNT(*) FROM wallet_transaction WHERE ride_id = ? AND type = 'commission') AS commissions", [b.insertId, rideId]);
      expect(counts).toEqual({ fares: 2, commissions: 1 });
      const [[u]] = await pool.query('SELECT wallet_balance, held_balance FROM `user` WHERE id = ?', [p]);
      expect(u).toEqual({ wallet_balance: '4.85', held_balance: '0.00' }); // one fare of 0.15 (10 km x the starting 0.025 / 2 = 0.125, a half rounds up), hold released once
    } finally {
      // the ledger rows cannot be deleted (append-only); the test database is rebuilt in afterAll
    }
  });
});
