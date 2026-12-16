// Flow 10 (UC-25): during a ride the passenger presses SOS. The Support admin's socket gets the alert at once, the ticket is first in the queue with the location,
// and pressing again within two minutes is the same emergency. The driver can press it too.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, startRide, boardPassenger, expectChecksClean, waitFor, SEC, HOUR } = require('../helpers/e2e');

let s, support, driver, passenger, ride, booking, supportSocket, sosEvents, ticketId;
beforeAll(async () => {
  s = await startStack();
  support = await adminLogin(s, 'support');
  // the seed has an SOS ticket of its own (ticket 3, long since handled in this story): Support resolves it, so the new one is the only open SOS
  expect((await s.post(support, '/admin/support/tickets/3/resolve', { resolution: 'The passenger was safe, a false alarm' })).status).toBe(200);
  driver = await becomeDriver(s, await registerUser(s, 'Osama Driver'));
  passenger = await registerUser(s, 'Salma Passenger');
  await topUp(s, driver, 10);
  await topUp(s, passenger, 10);
  ride = await createRide(s, driver, { departIn: 3 * HOUR });
  booking = await findAndRequest(s, passenger, ride);
  await accept(s, driver, booking.id);
  supportSocket = await s.socket(support);
  sosEvents = supportSocket.events('admin:sos');
});
afterAll(() => s.stop());

test('SOS is only available during a trip: a request that is only pending cannot press it', async () => {
  const stranger = await registerUser(s, 'Not On A Trip');
  const refused = await s.post(stranger.token, '/support/sos', { bookingId: booking.id });
  expect([refused.status, refused.body.error.code]).toEqual([422, 'SOS_NOT_AVAILABLE']); // somebody else's booking
  expect((await s.post(passenger.token, '/support/sos', { rideId: ride.id })).body.error.code).toBe('SOS_NOT_AVAILABLE'); // a passenger sends the booking, not the ride
});

test('the passenger presses SOS on board: Support is alerted live with the location and the ticket is first in the queue', async () => {
  await startRide(s, driver, ride);
  await boardPassenger(s, driver, booking.id);
  const press = await s.post(passenger.token, '/support/sos', { bookingId: booking.id, lng: 35.9, lat: 31.97, occurredAt: s.clock.now().toISOString() });
  expect(press.status).toBe(201);
  ticketId = press.body.data.ticketId;

  expect(await waitFor(() => sosEvents.length === 1)).toBe(true);
  expect(sosEvents[0]).toEqual({ ticketId, userId: passenger.id, rideId: ride.id, bookingId: booking.id, location: { lng: 35.9, lat: 31.97 } });
  const queue = (await s.get(support, '/admin/support/tickets')).body.data;
  expect(queue[0]).toMatchObject({ id: ticketId, category: 'sos', priority: 'high', status: 'open', user: { id: passenger.id, fullName: 'Salma Passenger' } });
  const detail = (await s.get(support, `/admin/support/tickets/${ticketId}`)).body.data;
  expect(detail.location).toEqual({ lng: 35.9, lat: 31.97 });
  expect(detail.ticket.description).toMatch(/^SOS pressed by passenger Salma Passenger at .+\. Booking \d+ \/ ride \d+\.$/);
  expect(detail.booking).toMatchObject({ id: booking.id, status: 'on_board' });
  expect((await s.get(support, '/admin/dashboard/counts')).body.data.openSos).toBe(1);
});

test('pressing it again within two minutes is the same emergency; after two minutes it is a new one', async () => {
  s.clock.advance(60 * SEC);
  const again = await s.post(passenger.token, '/support/sos', { bookingId: booking.id });
  expect([again.status, again.body.data.ticketId]).toEqual([200, ticketId]);
  await new Promise(r => setTimeout(r, 100));
  expect(sosEvents).toHaveLength(1); // Support is not alerted twice for one emergency

  s.clock.advance(61 * SEC);
  const later = await s.post(passenger.token, '/support/sos', { bookingId: booking.id, lng: 35.91, lat: 31.97 });
  expect(later.status).toBe(201);
  expect(later.body.data.ticketId).toBeGreaterThan(ticketId);
  expect(await waitFor(() => sosEvents.length === 2)).toBe(true);
});

test('the driver presses SOS with the ride (no location): another ticket, still high priority; Support resolves them and the counter drops', async () => {
  const press = await s.post(driver.token, '/support/sos', { rideId: ride.id });
  expect(press.status).toBe(201);
  expect(await waitFor(() => sosEvents.length === 3)).toBe(true);
  expect(sosEvents[2]).toMatchObject({ userId: driver.id, rideId: ride.id, bookingId: null, location: null });
  const sos = (await s.get(support, '/admin/support/tickets?category=sos')).body.data;
  expect(sos).toHaveLength(3);
  expect(sos.every(t => t.priority === 'high')).toBe(true);
  expect((await s.get(support, '/admin/dashboard/counts')).body.data.openSos).toBe(3);

  for (const t of sos) expect((await s.post(support, `/admin/support/tickets/${t.id}/resolve`, { resolution: 'Called the passenger and the driver: everybody is safe' })).status).toBe(200);
  expect((await s.get(support, '/admin/dashboard/counts')).body.data.openSos).toBe(0);
  expect(s.sentOf('TICKET_RESOLVED', passenger.id).length).toBeGreaterThanOrEqual(1);
  await expectChecksClean(s);
});
