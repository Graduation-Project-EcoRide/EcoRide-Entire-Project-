// Flow 6 (FR22): the driver arrives, waits 10 minutes and marks the passenger a no-show (the deposit goes to the driver). The passenger disputes it within 48 hours;
// Support opens the ticket, sees the chat and where the driver marked the arrival, and reverses the forfeit.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, startRide, expectChecksClean, wallet, NEAR_A, MIN, HOUR } = require('../helpers/e2e');

let s, driver, passenger, ride, booking, ticketId, support;
beforeAll(async () => {
  s = await startStack();
  driver = await becomeDriver(s, await registerUser(s, 'Zaid Driver'));
  passenger = await registerUser(s, 'Lina Passenger');
  await topUp(s, driver, 10);
  await topUp(s, passenger, 10);
  support = await adminLogin(s, 'support');
});
afterAll(() => s.stop());

test('the passenger is accepted, they exchange messages, the ride starts and the driver reaches the pickup point', async () => {
  ride = await createRide(s, driver, { departIn: 3 * HOUR });
  booking = await findAndRequest(s, passenger, ride);
  await accept(s, driver, booking.id);
  expect((await s.post(passenger.token, `/bookings/${booking.id}/messages`, { body: 'I am running late, 5 more minutes please' })).status).toBe(201);
  expect((await s.post(driver.token, `/bookings/${booking.id}/messages`, { body: 'I am at the pickup point now' })).status).toBe(201);

  await startRide(s, driver, ride);
  const arrived = await s.post(driver.token, `/bookings/${booking.id}/arrived`, { lng: NEAR_A.lng, lat: NEAR_A.lat });
  expect(arrived.status).toBe(200);
  expect(s.sentOf('DRIVER_ARRIVED', passenger.id)).toHaveLength(1);
});

test('after 9 minutes it is too early for a no-show; after 10 minutes the passenger is marked and the deposit goes to the driver', async () => {
  s.clock.advance(9 * MIN);
  const early = await s.post(driver.token, `/bookings/${booking.id}/no-show`, {});
  expect([early.status, early.body.error.code]).toEqual([422, 'NO_SHOW_TOO_EARLY']);
  expect(new Date(early.body.error.details.allowedAt).getTime()).toBe(s.clock.now().getTime() + MIN);

  s.clock.advance(MIN);
  const driverBefore = Number((await wallet(s, driver)).balance);
  const marked = await s.post(driver.token, `/bookings/${booking.id}/no-show`, {});
  expect(marked.status).toBe(200);
  expect(marked.body.data.status).toBe('no_show');
  expect(await wallet(s, passenger)).toMatchObject({ balance: '9.00', held: '0.00' });
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore + 1, 2);
  const told = s.sentOf('MARKED_NO_SHOW', passenger.id);
  expect(told).toHaveLength(1);
  expect(told[0].params.disputeUntil).toMatch(/\d{4}/); // the passenger is told until when the dispute is open (48 hours)
  expect(s.sentOf('DEPOSIT_RECEIVED', driver.id)).toHaveLength(1);
  await expectChecksClean(s);
});

test('the passenger disputes it: a no-show ticket for Support, with the 3-day deadline', async () => {
  s.clock.advance(5 * HOUR); // well inside the 48 hours
  const made = await s.post(passenger.token, '/support/tickets', { category: 'no_show_dispute', description: 'I was at the corner of the street, the driver did not wait', bookingId: booking.id });
  expect(made.status).toBe(201);
  ticketId = made.body.data.id;
  expect(s.sentOf('TICKET_RECEIVED', passenger.id)).toHaveLength(1);
  const queue = (await s.get(support, '/admin/support/tickets?category=no_show_dispute')).body.data;
  const entry = queue.find(t => t.id === ticketId);
  expect(entry).toMatchObject({ bookingId: booking.id, rideId: ride.id, user: { id: passenger.id } });
  expect(entry.decideBy).not.toBeNull();
});

test('Support sees the chat and where the driver marked the arrival, decides the driver was at the pickup point, and still reverses the forfeit on the passenger\'s proof', async () => {
  const detail = (await s.get(support, `/admin/support/tickets/${ticketId}`)).body.data;
  expect(detail.chat.map(m => m.body)).toEqual(['I am running late, 5 more minutes please', 'I am at the pickup point now']);
  expect(detail.noShowEvidence).toMatchObject({ pickupPoint: { lng: NEAR_A.lng, lat: NEAR_A.lat }, arrivedPoint: { lng: NEAR_A.lng, lat: NEAR_A.lat }, distanceM: 0 });
  expect(detail.booking).toMatchObject({ status: 'no_show', passenger: { id: passenger.id } });
  expect(detail.payments.map(p => [p.type, p.amount])).toEqual([['deposit_forfeit', '-1.00'], ['deposit_forfeit', '1.00']]);

  const driverBefore = Number((await wallet(s, driver)).balance);
  const reversal = await s.post(support, `/admin/support/bookings/${booking.id}/reverse-no-show`, { reason: 'The passenger was late by agreement in the chat' });
  expect(reversal.status).toBe(201);
  expect(reversal.body.data.reversalIds).toHaveLength(2);
  expect(await wallet(s, passenger)).toMatchObject({ balance: '10.00' });
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore - 1, 2);
  expect(s.sentOf('NO_SHOW_REVERSED').map(i => i.userId).sort()).toEqual([driver.id, passenger.id].sort());

  const resolved = await s.post(support, `/admin/support/tickets/${ticketId}/resolve`, { resolution: 'No-show reversed: the chat shows the passenger was asked to wait' });
  expect(resolved.body.data.status).toBe('resolved');
  expect(s.sentOf('TICKET_RESOLVED', passenger.id)).toHaveLength(1);
  expect((await s.post(support, `/admin/support/bookings/${booking.id}/reverse-no-show`, { reason: 'again' })).body.error.code).toBe('NOTHING_TO_REVERSE');
  await expectChecksClean(s);
});

test('a dispute after the 48 hours is refused', async () => {
  const other = await registerUser(s, 'Late Disputer');
  await topUp(s, other, 5);
  // a second no-show: a new ride, the passenger is accepted and never shows up; the dispute comes 49 hours later
  const ride2 = await createRide(s, driver, { departIn: 3 * HOUR });
  const b2 = await findAndRequest(s, other, ride2);
  await accept(s, driver, b2.id);
  await startRide(s, driver, ride2);
  await s.post(driver.token, `/bookings/${b2.id}/arrived`, { lng: NEAR_A.lng, lat: NEAR_A.lat });
  s.clock.advance(10 * MIN);
  expect((await s.post(driver.token, `/bookings/${b2.id}/no-show`, {})).status).toBe(200);
  s.clock.advance(49 * HOUR);
  const late = await s.post(other.token, '/support/tickets', { category: 'no_show_dispute', description: 'Too late, but I try', bookingId: b2.id });
  expect([late.status, late.body.error.code]).toEqual([422, 'NO_SHOW_DISPUTE_WINDOW_CLOSED']);
});
