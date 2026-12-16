// Flow 4 (FR17, UC-20): a cash trip. The passenger says they paid, the driver says nothing arrived; the dispute is a ticket in the Support queue with a live alert;
// Support decides "paid", the deposit hold is released and both are told.
const { startStack, registerUser, adminLogin, topUp, becomeDriver, tripToDropOff, expectChecksClean, wallet, waitFor } = require('../helpers/e2e');

let s, driver, passenger, trip, support, ticketId;
beforeAll(async () => {
  s = await startStack();
  driver = await becomeDriver(s, await registerUser(s, 'Hadi Driver'));
  passenger = await registerUser(s, 'Maya Passenger');
  await topUp(s, driver, 10);
  await topUp(s, passenger, 10);
  support = await adminLogin(s, 'support');
});
afterAll(() => s.stop());

test('a cash trip: the fare is due in cash, the wallet is untouched and the deposit stays held until the cash is settled', async () => {
  trip = await tripToDropOff(s, driver, passenger, { paymentMethod: 'cash' });
  expect(trip.drop).toMatchObject({ paid: false, booking: { paymentMethod: 'cash', status: 'completed', paymentStatus: 'unpaid' } });
  expect(s.sentOf('CASH_DUE', passenger.id)).toHaveLength(1);
  expect(s.sentOf('CASH_CONFIRM_REQUEST', driver.id)).toHaveLength(1);
  expect(await wallet(s, passenger)).toMatchObject({ balance: '10.00', held: '1.00' });
  const end = await s.post(driver.token, `/rides/${trip.ride.id}/end`, {});
  expect(end.status).toBe(200);
});

test('the passenger confirms the cash; the driver reports it unpaid: the payment is disputed and Support is alerted live', async () => {
  const alerts = (await s.socket(support)).events('admin:ticket');
  const confirmed = await s.post(passenger.token, `/bookings/${trip.booking.id}/cash/confirm`, {});
  expect([confirmed.status, confirmed.body.data.paid]).toEqual([200, false]);
  const report = await s.post(driver.token, `/bookings/${trip.booking.id}/cash/report-unpaid`, {});
  expect(report.status).toBe(200);
  ticketId = report.body.data.ticketId;
  expect(report.body.data.booking.paymentStatus).toBe('disputed');
  expect(await waitFor(() => alerts.some(a => a.ticketId === ticketId))).toBe(true);
  expect(alerts.find(a => a.ticketId === ticketId)).toMatchObject({ category: 'cash_dispute' });
  expect(s.sentOf('PAYMENT_DISPUTED').map(i => i.userId).sort()).toEqual([driver.id, passenger.id].sort());
  expect(await wallet(s, passenger)).toMatchObject({ held: '1.00' }); // the deposit stays held while Support decides (D11)
});

test('the ticket is in the Support queue with its 3-day deadline and the evidence of the booking', async () => {
  const queue = await s.get(support, '/admin/support/tickets?category=cash_dispute');
  const entry = queue.body.data.find(t => t.id === ticketId);
  expect(entry).toMatchObject({ category: 'cash_dispute', status: 'open', bookingId: trip.booking.id, user: { id: passenger.id } });
  expect(new Date(entry.decideBy).getTime() - new Date(entry.createdAt).getTime()).toBe(3 * 24 * 3600 * 1000);
  const detail = (await s.get(support, `/admin/support/tickets/${ticketId}`)).body.data;
  expect(detail.booking).toMatchObject({ id: trip.booking.id, paymentMethod: 'cash', paymentStatus: 'disputed', passenger: { id: passenger.id } });
  expect(detail.payments.every(p => p.type !== 'fare')).toBe(true);
});

test('Support decides "paid": the booking is paid, the deposit is released, the ticket is resolved, both are told and may rate', async () => {
  const decision = await s.post(support, `/admin/support/bookings/${trip.booking.id}/cash-decision`, { outcome: 'paid', reason: 'The driver confirmed by phone that the cash arrived' });
  expect(decision.status).toBe(200);
  expect(decision.body.data.paymentStatus).toBe('paid');
  expect(await wallet(s, passenger)).toMatchObject({ balance: '10.00', held: '0.00' });
  const ticket = (await s.get(support, `/admin/support/tickets/${ticketId}`)).body.data.ticket;
  expect(ticket).toMatchObject({ status: 'resolved', resolution: 'paid: The driver confirmed by phone that the cash arrived' });
  expect(s.sentOf('FARE_PAID').map(i => i.userId).sort()).toEqual([driver.id, passenger.id].sort());
  expect(s.sentOf('TICKET_RESOLVED', passenger.id)).toHaveLength(1);
  expect((await s.post(passenger.token, `/bookings/${trip.booking.id}/rating`, { rating: 5 })).status).toBe(201); // paid, so it can be rated
  expect((await s.post(support, `/admin/support/bookings/${trip.booking.id}/cash-decision`, { outcome: 'paid', reason: 'again' })).body.error.code).toBe('NOT_DISPUTED');
  await expectChecksClean(s);
});
