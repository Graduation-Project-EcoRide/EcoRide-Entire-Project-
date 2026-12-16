// Flow 7 (FR09 exception 2): a wallet passenger cannot pay the fare. A day later the system defaults the booking (the deposit goes to the driver, the rest becomes a
// debt, the balance is negative and new requests are refused). A top-up is approved: the debt is recovered first and the driver is credited.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, tripToDropOff, expectChecksClean, wallet, waitFor, NEAR_A, NEAR_B, HOUR } = require('../helpers/e2e');

let s, driver, passenger, trip, fare;
beforeAll(async () => {
  s = await startStack();
  // the Super Admin raises the rate so that a short trip costs more than the passenger has (the rate is copied into each ride when it is created)
  const rate = await s.put(await adminLogin(s, 'super'), '/admin/settings/rate_per_km_electric', { value: '0.600', reason: 'Test of a high fare' });
  expect(rate.status).toBe(200);
  driver = await becomeDriver(s, await registerUser(s, 'Fadi Driver'));
  passenger = await registerUser(s, 'Rana Passenger');
  await topUp(s, driver, 10);
  await topUp(s, passenger, 1); // exactly the deposit
});
afterAll(() => s.stop());

test('the trip ends and the wallet cannot cover the fare: the booking stays unpaid, the deposit stays held, the passenger is asked to top up', async () => {
  trip = await tripToDropOff(s, driver, passenger);
  expect(trip.ride.ratePerKm).toBe('0.600');
  fare = Number(trip.drop.fare);
  expect(fare).toBeGreaterThan(1); // more than the whole balance
  expect(trip.drop).toMatchObject({ paid: false, booking: { status: 'completed', paymentStatus: 'unpaid' } });
  expect(await wallet(s, passenger)).toMatchObject({ balance: '1.00', held: '1.00', available: '0.00' });
  expect(s.sentOf('TOP_UP_TO_PAY', passenger.id)).toHaveLength(1);
  expect((await s.post(passenger.token, `/bookings/${trip.booking.id}/pay`, {})).body.error.code).toBe('INSUFFICIENT_BALANCE');
  expect((await s.post(driver.token, `/rides/${trip.ride.id}/end`, {})).status).toBe(200);
  expect(s.sentOf('FARE_PAID', driver.id)).toHaveLength(0); // the driver has not been paid yet
});

test('23 hours later nothing happens; after 24 hours the hourly job defaults the booking: the deposit goes to the driver and the rest is a debt', async () => {
  s.clock.advance(23 * HOUR);
  // the job acts on every due row of the database, the seed's old unpaid booking 15 included: only THIS booking must still be left alone
  expect((await s.runJob('defaultUnpaid')).bookingIds).not.toContain(trip.booking.id);
  expect((await s.get(passenger.token, `/bookings/${trip.booking.id}`)).body.data.paymentStatus).toBe('unpaid');
  s.clock.advance(HOUR + 1000);
  const driverBefore = Number((await wallet(s, driver)).balance);
  const result = await s.runJob('defaultUnpaid');
  expect(result.bookingIds).toEqual([trip.booking.id]); // (the seed's booking 15 was defaulted by the run above)

  const debt = fare - 1;
  expect(Number((await wallet(s, passenger)).balance)).toBeCloseTo(-debt, 2); // the deposit is gone and the rest is owed
  expect((await wallet(s, passenger)).held).toBe('0.00');
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore + 1, 2); // the driver has the deposit; the debt will follow
  const defaulted = (await s.get(passenger.token, `/bookings/${trip.booking.id}`)).body.data;
  expect(defaulted).toMatchObject({ status: 'completed', paymentStatus: 'defaulted' });
  expect(s.sentOf('BOOKING_DEFAULTED', passenger.id)[0].params.debt).toBe(debt.toFixed(2));
  expect(s.sentOf('DEPOSIT_RECEIVED', driver.id)).toHaveLength(1);
  expect((await s.runJob('defaultUnpaid')).affected).toBe(0); // safe to run again
  await expectChecksClean(s);
});

test('with a negative balance new requests are refused and the wallet says so', async () => {
  const w = await wallet(s, passenger);
  expect(w).toMatchObject({ canRequestRides: false });
  const ride2 = await createRide(s, driver, { departIn: 3 * HOUR });
  const refused = await s.post(passenger.token, '/bookings', { rideId: ride2.id, pickup: NEAR_A, dropoff: NEAR_B, paymentMethod: 'wallet' });
  expect([refused.status, refused.body.error.code]).toEqual([422, 'NEGATIVE_BALANCE']);
  expect((await s.post(passenger.token, '/wallet/withdrawals', { amount: '1.00', payoutName: 'Rana Ahmad Ali Khalil', payoutAlias: 'rana.cliq' })).body.error.code).toBe('NEGATIVE_BALANCE');
});

test('a top-up is approved: the debt is settled first and paid to the driver, the rest stays in the wallet', async () => {
  const driverBefore = Number((await wallet(s, driver)).balance);
  const debt = fare - 1;
  await topUp(s, passenger, 5);
  expect(Number((await wallet(s, passenger)).balance)).toBeCloseTo(5 - debt, 2);
  expect(Number((await wallet(s, driver)).balance)).toBeCloseTo(driverBefore + debt, 2);
  const ledger = (await s.get(driver.token, '/wallet/transactions?pageSize=50')).body.data;
  expect(ledger.find(t => t.type === 'debt_recovery')).toMatchObject({ amount: debt.toFixed(2), bookingId: trip.booking.id });
  expect(await waitFor(() => s.sentOf('DEBT_RECOVERED', driver.id).length === 1)).toBe(true);
  expect(s.sentOf('DEBT_RECOVERED', driver.id)[0].params.amount).toBe(debt.toFixed(2));
  expect((await wallet(s, passenger)).canRequestRides).toBe(true);
  // the whole fare reached the driver, in the end: the deposit first, the debt next (less the commission)
  const earned = Number((await wallet(s, driver)).balance) - 10;
  expect(earned).toBeCloseTo(fare - 0.10, 2);

  const ride3 = await createRide(s, driver, { departIn: 4 * HOUR });
  expect((await s.post(passenger.token, '/bookings', { rideId: ride3.id, pickup: NEAR_A, dropoff: NEAR_B, paymentMethod: 'wallet' })).status).toBe(201); // requests work again
  await expectChecksClean(s);
});
