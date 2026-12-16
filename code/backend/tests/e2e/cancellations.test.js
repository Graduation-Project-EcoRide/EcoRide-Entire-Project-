// Flow 5 (UC-04, UC-24, FR10, FR18): a passenger cancels late and loses the deposit to the driver; the driver removes two passengers late and pays each 1.00 JOD;
// the driver's third late action (cancelling the ride) opens a flag ticket at once, visible in the Support queue with a live alert.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, expectChecksClean, wallet, waitFor, MIN, HOUR } = require('../helpers/e2e');

let s, driver, p1, p2, p3, ride, b1, b2, b3, support;
// the late-cancellation flags of THIS driver (the seed has a system_review ticket of its own for another driver)
const flagsOfDriver = async () => (await s.get(support, '/admin/support/tickets?category=system_review')).body.data.filter(t => t.user.id === driver.id);
beforeAll(async () => {
  s = await startStack();
  driver = await becomeDriver(s, await registerUser(s, 'Tariq Driver'));
  [p1, p2, p3] = [await registerUser(s, 'Passenger One'), await registerUser(s, 'Passenger Two'), await registerUser(s, 'Passenger Three')];
  for (const u of [driver, p1, p2, p3]) await topUp(s, u, 10);
  support = await adminLogin(s, 'support');
  ride = await createRide(s, driver, { departIn: 3 * HOUR, seats: 3 });
  b1 = await findAndRequest(s, p1, ride); b2 = await findAndRequest(s, p2, ride); b3 = await findAndRequest(s, p3, ride);
  for (const b of [b1, b2, b3]) await accept(s, driver, b.id);
});
afterAll(() => s.stop());

test('16 minutes after the acceptance the passenger is told what cancelling costs and cancels: the deposit goes to the driver', async () => {
  s.clock.advance(16 * MIN); // more than 15 minutes since the acceptance, and the ride is only 3 hours away: not free
  const preview = await s.get(p1.token, `/bookings/${b1.id}/cancellation-preview`);
  expect(preview.body.data).toEqual({ cancellable: true, free: false, rule: 'late', depositAtRisk: '1.00' });
  const driverBefore = Number((await wallet(s, driver)).balance);

  const cancel = await s.post(p1.token, `/bookings/${b1.id}/cancel`, {});
  expect(cancel.status).toBe(200);
  expect(cancel.body.data).toMatchObject({ depositRefunded: false, booking: { status: 'cancelled', cancelledBy: 'passenger' } });
  expect(await wallet(s, p1)).toMatchObject({ balance: '9.00', held: '0.00' });
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore + 1, 2);
  expect(s.sentOf('DEPOSIT_RECEIVED', driver.id)).toHaveLength(1);
  expect((await s.get(driver.token, `/rides/${ride.id}`)).body.data).toMatchObject({ seatsAvailable: 1 }); // the seat is back
  await expectChecksClean(s);
});

test('the driver removes a passenger 16 minutes after accepting: it is late, so the passenger gets the deposit back and 1.00 JOD from the driver', async () => {
  const driverBefore = Number((await wallet(s, driver)).balance);
  const removal = await s.post(driver.token, `/bookings/${b2.id}/remove`, { reasonCode: 'VEHICLE_PROBLEM' });
  expect(removal.status).toBe(200);
  expect(removal.body.data).toMatchObject({ late: true, compensation: '1.00', booking: { status: 'cancelled', cancelledBy: 'driver' } });
  expect(await wallet(s, p2)).toMatchObject({ balance: '11.00', held: '0.00' });
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore - 1, 2);
  expect(s.sentOf('PASSENGER_REMOVED', p2.id)[0].params.compensation).toBe('1.00');
  expect(await flagsOfDriver()).toEqual([]); // one is not a pattern
  await expectChecksClean(s);
});

test('a second late removal, then cancelling the ride itself: the third late action opens the flag ticket at once and alerts Support live', async () => {
  const alerts = (await s.socket(support)).events('admin:flag');
  expect((await s.post(driver.token, `/bookings/${b3.id}/remove`, { reasonCode: 'EMERGENCY' })).body.data).toMatchObject({ late: true, compensation: '1.00' });
  expect(await wallet(s, p3)).toMatchObject({ balance: '11.00' });
  expect(await flagsOfDriver()).toEqual([]); // still two

  const preview = await s.get(driver.token, `/rides/${ride.id}/cancellation-preview`);
  expect(preview.body.data).toMatchObject({ late: true, affectedPassengers: 0 }); // nobody is left to compensate
  const cancel = await s.post(driver.token, `/rides/${ride.id}/cancel`, { reasonCode: 'SCHEDULE_CHANGE' });
  expect(cancel.status).toBe(200);
  expect(cancel.body.data).toMatchObject({ late: true, ride: { status: 'cancelled', cancelledBy: 'driver' } });

  const flags = await flagsOfDriver();
  expect(flags).toHaveLength(1);
  expect(flags[0]).toMatchObject({ category: 'system_review', status: 'open', user: { id: driver.id }, rideId: null });
  expect(flags[0].description).toMatch(/^LATE_CANCELLATIONS driver \d+: 3 late cancellations/);
  expect(await waitFor(() => alerts.length === 1)).toBe(true);
  expect(alerts[0]).toEqual({ driverId: driver.id, ticketId: flags[0].id });

  // the hourly flag job finds nothing more to do: the flag is already open
  expect((await s.runJob('flagLateCancellers')).affected).toBe(0);
  expect(await flagsOfDriver()).toHaveLength(1);
  await expectChecksClean(s);
});

test('Support clears the flag by resolving the ticket', async () => {
  const flag = (await flagsOfDriver())[0];
  const resolved = await s.post(support, `/admin/support/tickets/${flag.id}/resolve`, { resolution: 'Spoke to the driver: the vehicle was in the workshop' });
  expect(resolved.body.data).toMatchObject({ status: 'resolved' });
  expect(await flagsOfDriver()).toEqual([]);
});
