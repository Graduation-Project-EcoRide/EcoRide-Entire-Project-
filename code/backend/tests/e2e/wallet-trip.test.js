// Flow 3 (UC-03, UC-14, UC-26, UC-05, UC-06, UC-09, UC-10, FR11, FR21, FR23): the main journey. Two passengers find a ride, the driver accepts both, they chat live,
// the ride starts and they follow the driver on the map, both are picked up, one is dropped off early, the ride ends, fares and the commission are charged,
// everybody rates, the history lists it, and the revenue and carbon reports include it. Over real HTTP and real sockets, with the fake clock.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, startRide, boardPassenger, expectChecksClean, wallet, waitFor, SEC, HOUR } = require('../helpers/e2e');
const { ammanToday } = require('../../src/lib/time');

let s, driver, p1, p2, ride, b1, b2, startDate, sockets = {}, fares = {};
beforeAll(async () => {
  s = await startStack();
  startDate = ammanToday(s.clock.now());
  driver = await becomeDriver(s, await registerUser(s, 'Layla Driver'));
  p1 = await registerUser(s, 'Sami Passenger');
  p2 = await registerUser(s, 'Dana Passenger');
  for (const u of [driver, p1, p2]) await topUp(s, u, 10);
});
afterAll(() => s.stop());

const fix = async (step, accuracy = 5) => {
  const ack = await sockets.driver.emit('location:update', { rideId: ride.id, lng: 35.9, lat: 31.95 + step * 0.0045, accuracy }); // 0.50 km per step
  s.clock.advance(10 * SEC);
  return ack;
};

test('search finds the ride; both passengers request a seat (1.00 JOD held each); the driver sees both requests', async () => {
  ride = await createRide(s, driver, { departIn: 3 * HOUR, seats: 3 });
  b1 = await findAndRequest(s, p1, ride);
  b2 = await findAndRequest(s, p2, ride);
  expect([b1.status, b2.status]).toEqual(['pending', 'pending']);
  expect(b1.fareRange.max).toMatch(/^\d+\.\d{2}$/);
  expect(await wallet(s, p1)).toMatchObject({ balance: '10.00', held: '1.00', available: '9.00' });
  const requests = await s.get(driver.token, `/rides/${ride.id}/requests`);
  expect(requests.body.data.map(r => [r.id, r.passenger.fullName])).toEqual([[b1.id, 'Sami Passenger'], [b2.id, 'Dana Passenger']]);
});

test('the driver accepts both: the ride has one seat left, the passengers are told, the chat opens', async () => {
  await accept(s, driver, b1.id);
  await accept(s, driver, b2.id);
  expect((await s.get(driver.token, `/rides/${ride.id}`)).body.data).toMatchObject({ status: 'available', seatsAvailable: 1, counts: { accepted: 2, pending: 0 } });
  expect(s.sentOf('BOOKING_ACCEPTED').map(i => i.userId).sort()).toEqual([p1.id, p2.id].sort());
  const detail = await s.get(p1.token, `/bookings/${b1.id}`);
  expect(detail.body.data).toMatchObject({ status: 'accepted', chatOpen: true });
  expect(detail.body.data.ride.vehicle.plateNumber).toMatch(/^E2E-/); // the plate is shown once accepted (F47)
});

test('the driver and a passenger chat, each message arriving live on the other\'s socket', async () => {
  sockets.driver = await s.socket(driver.token);
  sockets.p1 = await s.socket(p1.token);
  sockets.p2 = await s.socket(p2.token);
  const toDriver = sockets.driver.events('chat:message'), toP1 = sockets.p1.events('chat:message');

  expect((await s.post(p1.token, `/bookings/${b1.id}/messages`, { body: 'Hi, I will wait at the gate' })).status).toBe(201);
  expect(await waitFor(() => toDriver.length === 1)).toBe(true);
  expect(toDriver[0]).toMatchObject({ bookingId: b1.id, message: { senderId: p1.id, body: 'Hi, I will wait at the gate' } });
  expect((await s.post(driver.token, `/bookings/${b1.id}/messages`, { body: 'Great, see you there' })).status).toBe(201);
  expect(await waitFor(() => toP1.some(m => m.message.senderId === driver.id))).toBe(true);

  const history = await s.get(p1.token, `/bookings/${b1.id}/messages`);
  expect(history.body.data.map(m => [m.mine, m.body])).toEqual([[true, 'Hi, I will wait at the gate'], [false, 'Great, see you there']]);
  expect((await s.get(p2.token, `/bookings/${b1.id}/messages`)).status).toBe(404); // the other passenger cannot read it
});

test('the ride starts: the passengers join the ride room and see the driver move; both are picked up', async () => {
  await startRide(s, driver, ride);
  expect(s.sentOf('RIDE_STARTED').map(i => i.userId).sort()).toEqual([p1.id, p2.id].sort());
  for (const key of ['driver', 'p1', 'p2']) expect(await sockets[key].emit('ride:join', { rideId: ride.id })).toEqual({ ok: true });
  const seen1 = sockets.p1.events('ride:location'), seen2 = sockets.p2.events('ride:location');

  expect(await fix(0)).toMatchObject({ ok: true, km: 0 });
  await boardPassenger(s, driver, b1.id);
  await boardPassenger(s, driver, b2.id);
  expect((await s.get(p1.token, `/bookings/${b1.id}`)).body.data).toMatchObject({ status: 'on_board', chatOpen: false }); // the chat closes when boarding
  expect((await s.post(p1.token, `/bookings/${b1.id}/messages`, { body: 'too late' })).body.error.code).toBe('CHAT_CLOSED');

  for (let step = 1; step <= 4; step++) expect((await fix(step)).ok).toBe(true);
  expect(await waitFor(() => seen1.length === 5 && seen2.length === 5)).toBe(true);
  expect(seen1.at(-1)).toMatchObject({ rideId: ride.id, lng: 35.9 });
  expect(seen1.at(-1).lat).toBeCloseTo(31.95 + 4 * 0.0045, 6);
  const where = await s.get(p1.token, `/rides/${ride.id}/location`);
  expect(where.body.data.lat).toBeCloseTo(31.95 + 4 * 0.0045, 6);
  expect((await s.get(driver.token, `/rides/${ride.id}`)).body.data.actualKm).toBeCloseTo(2, 1);
});

test('one passenger is dropped off early: the fare is charged from the wallet and the deposit comes back', async () => {
  const drop = await s.post(driver.token, `/bookings/${b1.id}/drop-off`, {});
  expect(drop.status).toBe(200);
  expect(drop.body.data).toMatchObject({ paid: true, fallback: false, booking: { status: 'completed', paymentStatus: 'paid' } });
  fares.p1 = Number(drop.body.data.fare);
  expect(fares.p1).toBeGreaterThan(0);
  expect(Number((await wallet(s, p1)).balance)).toBeCloseTo(10 - fares.p1, 2);
  expect((await wallet(s, p1)).held).toBe('0.00');
  expect(s.sentOf('DROPPED_OFF', p1.id)).toHaveLength(1);
  expect(s.sentOf('FARE_PAID', driver.id).length).toBeGreaterThanOrEqual(1);
});

test('the driver ends the ride: the last passenger is charged for the whole distance and the commission is charged once', async () => {
  for (let step = 5; step <= 6; step++) await fix(step);
  const driverBefore = Number((await wallet(s, driver)).balance);
  const end = await s.post(driver.token, `/rides/${ride.id}/end`, {});
  expect(end.status).toBe(200);
  expect(end.body.data.ride).toMatchObject({ status: 'completed' });
  expect(end.body.data.actualKm).toBeCloseTo(3, 1);
  expect(end.body.data.fares.map(f => [f.bookingId, f.paid, f.fallback])).toEqual([[b2.id, true, false]]);
  fares.p2 = Number(end.body.data.fares[0].fare);
  expect(fares.p2).toBeGreaterThanOrEqual(fares.p1); // 3 km against 2 km, partly shared; at 0.025 JOD per km both are the 0.05 minimum
  // F56: the commission is the 0.10 setting, at most 20% of what the ride earned: here 20% of the two small fares
  fares.commission = Math.min(0.10, Math.floor(Math.round((fares.p1 + fares.p2) * 100) * 0.2) / 100);
  expect(Number(end.body.data.commission)).toBeCloseTo(fares.commission, 2);
  expect(fares.commission).toBeLessThan(0.10);

  expect(Number((await wallet(s, p2)).balance)).toBeCloseTo(10 - fares.p2, 2);
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore + fares.p2 - fares.commission, 2);
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(10 + fares.p1 + fares.p2 - fares.commission, 2); // everything the passengers paid, less the commission
  expect(s.sentOf('RATE_TRIP', p1.id)).toHaveLength(1);
  expect(s.sentOf('RATE_TRIP', p2.id)).toHaveLength(1);
  expect(s.deps.tracker.kmFor(ride.id)).toBeNull(); // the live state is gone
  await expectChecksClean(s);
});

test('everybody rates; the driver\'s public profile shows the average; the pending list shrinks', async () => {
  expect((await s.post(p1.token, `/bookings/${b1.id}/rating`, { rating: 5, review: 'Smooth and on time' })).status).toBe(201);
  expect((await s.post(p2.token, `/bookings/${b2.id}/rating`, { rating: 4 })).status).toBe(201);
  expect((await s.post(driver.token, `/bookings/${b1.id}/rating`, { rating: 4, review: 'Polite' })).status).toBe(201);
  expect((await s.post(p1.token, `/bookings/${b1.id}/rating`, { rating: 1 })).body.error.code).toBe('RATING_NOT_ALLOWED'); // once only

  const profile = await s.get(p2.token, `/users/${driver.id}/profile`);
  expect(profile.body.data.rating.asDriver).toEqual({ average: 4.5, count: 2 });
  expect(profile.body.data.reviews.map(r => r.review)).toEqual(['Smooth and on time']);
  const pending = await s.get(driver.token, '/ratings/pending');
  expect(pending.body.data.map(r => [r.bookingId, r.role])).toEqual([[b2.id, 'driver']]); // the driver has not rated the second passenger yet
  expect((await s.get(p1.token, '/ratings/pending')).body.data).toEqual([]);
});

test('the history lists the trip with its fare and ratings, for the passenger and for the driver', async () => {
  const mine = await s.get(p1.token, '/bookings/mine?status=past');
  const entry = mine.body.data.find(b => b.id === b1.id);
  expect(entry).toMatchObject({ status: 'completed', paymentStatus: 'paid', paymentMethod: 'wallet', rating: { given: 5, received: 4 } });
  expect(Number(entry.fare)).toBeCloseTo(fares.p1, 2);
  const rides = await s.get(driver.token, '/rides/mine?status=past');
  const summary = rides.body.data.find(r => r.id === ride.id);
  expect(summary).toMatchObject({ status: 'completed', endedBy: 'driver', completedBookings: 2 });
  expect(Number(summary.fareTotal)).toBeCloseTo(fares.p1 + fares.p2, 2);
  expect((await s.get(p1.token, '/bookings/mine?status=active')).body.data).toEqual([]);
});

test('the revenue, completed-rides and carbon reports include the ride', async () => {
  const finance = await adminLogin(s, 'finance');
  const range = `from=${startDate}&to=${ammanToday(s.clock.now())}`;
  const revenue = await s.get(finance, `/admin/reports/revenue?${range}`);
  expect(revenue.body.data).toMatchObject({ revenue: fares.commission.toFixed(2), gross: fares.commission.toFixed(2), ridesCharged: 1, noData: false });
  const rides = await s.get(finance, `/admin/reports/completed-rides?${range}`);
  expect(rides.body.data).toMatchObject({ total: 1, byVehicleType: { electric: 1, hybrid: 0 } });
  const carbon = await s.get(await adminLogin(s, 'support'), `/admin/reports/carbon?${range}`);
  expect(carbon.body.data.totals.rides).toBe(1);
  expect(carbon.body.data.rides[0]).toMatchObject({ rideId: ride.id, vehicleType: 'electric' });
  expect(carbon.body.data.rides[0].passengerKm).toBeCloseTo(5, 0); // 2 km + 3 km
  expect(carbon.body.data.totals.avoidedKg).toBeGreaterThan(0);
  await expectChecksClean(s);
});
