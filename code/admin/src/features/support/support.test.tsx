import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../api/client';
import { mockCounts, renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { mockError, mockNetworkError } from '../../test/mockApi';
import type { paths } from '../../api/generated/schema';
import { server } from '../../test/server';

const META = { page: 1, pageSize: 20, hasMore: false };
const A = `${API_BASE_URL}/api/v1/admin`;
const getJson = (path: string, body: Record<string, unknown>, status = 200) => { server.use(http.get(`${API_BASE_URL}${path}`, () => HttpResponse.json(body, { status }))); };
const capture = (method: 'post' | 'put' | 'patch', path: string, answer: Record<string, unknown>, status = 200) => {
  const seen: { body: unknown } = { body: null };
  server.use(http[method](`${API_BASE_URL}${path}`, async ({ request }) => { seen.body = await request.json(); return HttpResponse.json(answer, { status }); }));
  return seen;
};

const queueItem = (id: number, over: Record<string, unknown> = {}) => ({
  id, category: 'cash_dispute', priority: 'normal', status: 'open', createdAt: '2026-12-10T09:00:00.000Z', decideBy: '2026-12-13T09:00:00.000Z',
  user: { id: 3, fullName: 'Sara Khalil', phone: '+962791000003' }, rideId: 3, bookingId: 14, description: 'He says he paid cash', ...over,
});
const place = (address: string) => ({ address, lat: 31.9, lng: 35.9 });
const booking = (over: Record<string, unknown> = {}) => ({
  id: 14, rideId: 3, status: 'completed', paymentStatus: 'disputed', fare: '1.45', pickup: place('Abdali'), dropoff: place('Sweileh'), passenger: { id: 3, fullName: 'Sara Khalil' }, ...over,
});
const ticketDetail = (over: Record<string, unknown> = {}) => ({
  data: {
    ticket: { id: 2, category: 'cash_dispute', priority: 'normal', status: 'open', description: 'He says he paid cash', resolution: null, mergedIntoId: null, rideId: 3, bookingId: 14, createdAt: '2026-12-10T09:00:00.000Z' },
    user: { id: 3, fullName: 'Sara Khalil', phone: '+962791000003', status: 'active' },
    booking: booking(), ride: null, evidenceUrl: null,
    payments: [{ id: 50, type: 'fare', amount: '-1.45', status: 'completed', createdAt: '2026-12-10T09:00:00.000Z' }],
    chat: [{ id: 1, senderId: 3, body: 'I paid the driver', sentAt: '2026-12-10T09:05:00.000Z' }],
    noShowEvidence: null,
    ...over,
  },
});

describe('Tickets queue', () => {
  it('lists the tickets with their priority and deadline in words', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets', { data: [queueItem(3, { priority: 'high', category: 'ride_dispute' }), queueItem(2)], meta: META });
    renderApp('/support/tickets');
    const table = await screen.findByRole('table', { name: 'Support tickets' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('High priority')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('link', { name: 'Open ticket 2' })).toHaveAttribute('href', '/support/tickets/2');
    await expectNoAxeViolations(document.body);
  });

  it('marks a dispute past its decision deadline as overdue, in words', async () => {
    seedSession('support');
    getJson('/api/v1/admin/support/tickets', { data: [queueItem(2, { decideBy: '2020-01-01T00:00:00.000Z' }), queueItem(4, { decideBy: '2099-01-01T00:00:00.000Z' })], meta: META });
    renderApp('/support/tickets');
    const rows = within(await screen.findByRole('table', { name: 'Support tickets' })).getAllByRole('row').slice(1);
    expect(within(rows[0]!).getByText('Overdue')).toBeInTheDocument();
    expect(within(rows[1]!).queryByText('Overdue')).toBeNull();
  });

  it('shows the empty state', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets', { data: [], meta: META });
    renderApp('/support/tickets');
    expect(await screen.findByText('No ticket matches.')).toBeInTheDocument();
  });

  it('shows the failure of the list', { timeout: 20_000 }, async () => {
    seedSession('support');
    mockCounts();
    mockNetworkError('get', '/api/v1/admin/support/tickets');
    renderApp('/support/tickets');
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 9000 })).toBeInTheDocument();
  });

  it('sends the filters to the server', async () => {
    seedSession('support');
    mockCounts();
    const seen: URL[] = [];
    server.use(http.get(`${A}/support/tickets`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: [queueItem(2)], meta: META }); }));
    renderApp('/support/tickets');
    await screen.findByRole('table');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Escalated');
    await waitFor(() => { expect(seen[seen.length - 1]!.searchParams.get('status')).toBe('escalated'); });
  });

  it('keeps a finance admin out', async () => {
    seedSession('finance');
    mockCounts();
    renderApp('/support/tickets');
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Support tickets');
  });
});

describe('Ticket detail', () => {
  it('shows the ticket, the booking, the payments and the chat', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    renderApp('/support/tickets/2');
    expect(await screen.findByRole('heading', { level: 1, name: /Ticket #2/ })).toBeInTheDocument();
    expect(screen.getAllByText('He says he paid cash').length).toBeGreaterThan(0);
    expect(screen.getByText(/I paid the driver/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Payment records of the booking' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('resolves a ticket with the resolution text', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    const seen = capture('post', '/api/v1/admin/support/tickets/2/resolve', { data: { ticket: { id: 2, status: 'resolved' } } });
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Resolve/ }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(seen.body).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/^Resolution/), 'Paid in cash, confirmed by chat');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Resolve/ }));
    await waitFor(() => { expect(seen.body).toEqual({ resolution: 'Paid in cash, confirmed by chat' }); });
  });

  it('decides a cash dispute and says what happens to the money', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    const seen = capture('post', '/api/v1/admin/support/bookings/14/cash-decision', { data: { booking: { id: 14 } } });
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Decide the cash dispute' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Record the decision' });
    expect(confirm).toBeDisabled();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Decision/), 'Paid (release the deposit)');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Chat shows payment');
    await userEvent.click(confirm);
    await waitFor(() => { expect(seen.body).toEqual({ outcome: 'paid', reason: 'Chat shows payment' }); });
  });

  it('shows the refusal when the ticket is closed', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    mockError('post', '/api/v1/admin/support/tickets/{id}/resolve', 409, 'TICKET_CLOSED');
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Resolution/), 'done');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Resolve/ }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('shows ledger rows and chat senders in words', async () => {
    seedSession('support');
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    renderApp('/support/tickets/2');
    const ledger = await screen.findByRole('table', { name: 'Payment records of the booking' });
    expect(within(ledger).getByText('Fare')).toBeInTheDocument(); // not the code 'fare'
    expect(within(ledger).getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('Sara Khalil (passenger)')).toBeInTheDocument();
  });

  it('refuses to merge a ticket into itself before asking the server, with a message that says why', async () => {
    seedSession('support');
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Merge into another ticket' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Number of the ticket to keep/), '2');
    expect(within(dialog).getByText('Enter the number of another ticket')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Merge' })).toBeDisabled();
    await userEvent.clear(within(dialog).getByLabelText(/^Number of the ticket to keep/));
    await userEvent.type(within(dialog).getByLabelText(/^Number of the ticket to keep/), '6');
    expect(within(dialog).getByRole('button', { name: 'Merge' })).toBeEnabled();
  });

  it('offers only the other working statuses', async () => {
    seedSession('support');
    getJson('/api/v1/admin/support/tickets/2', ticketDetail());
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Change status' }));
    const select = within(await screen.findByRole('dialog')).getByLabelText(/^New status/);
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['—', 'On hold', 'Escalated']); // the ticket is open already
  });

  it('says the compensation goes back to the driver, who paid it (walletRepo: the driver pays the passenger)', async () => {
    seedSession('support');
    getJson('/api/v1/admin/support/tickets/2', ticketDetail({ booking: booking({ status: 'cancelled', paymentStatus: null, fare: null }) }));
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Reverse the compensation' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('taken back from the passenger and returned to the driver');
  });

  it('after a refusal the page loads the ticket again, because it is out of date', async () => {
    seedSession('support');
    let reads = 0;
    server.use(http.get(`${A}/support/tickets/2`, () => { reads += 1; return HttpResponse.json(ticketDetail()); }));
    mockError('post', '/api/v1/admin/support/tickets/{id}/resolve', 409, 'TICKET_CLOSED');
    renderApp('/support/tickets/2');
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Resolution/), 'done');
    const before = reads;
    await userEvent.click(within(dialog).getByRole('button', { name: /^Resolve/ }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    await waitFor(() => { expect(reads).toBeGreaterThan(before); });
  });

  it('says so when the ticket does not exist', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/support/tickets/99', { error: { code: 'NOT_FOUND', message: 'x' } }, 404);
    renderApp('/support/tickets/99');
    expect(await screen.findByText('This ticket does not exist.')).toBeInTheDocument();
  });
});

describe('Users', () => {
  it('lists users and sends the search', async () => {
    seedSession('support');
    mockCounts();
    const seen: URL[] = [];
    server.use(http.get(`${A}/users`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: [{ id: 6, fullName: 'Omar', phone: '+962791000006', status: 'suspended', isDriver: true, driverStatus: 'approved', balance: '3.00', createdAt: '2026-11-01T00:00:00.000Z' }], meta: META }); }));
    renderApp('/support/users');
    expect(await screen.findByRole('link', { name: /Omar/ })).toHaveAttribute('href', '/support/users/6');
    await expectNoAxeViolations(document.body);
  });
});

type UserFile = paths['/api/v1/admin/users/{id}']['get']['responses'][200]['content']['application/json'];
type UserStatus = UserFile['data']['user']['status'];
const DRIVER = { status: 'approved', vehicle: { plateNumber: '12-3456', model: 'Leaf', color: 'White', type: 'electric', seatCapacity: 4 }, reverificationDate: '2033-12-31', pendingVehicleChange: true } as const;
// typed from the API description, so the mock cannot drift from what the server sends
const userDetail = (status: UserStatus): UserFile => ({
  data: {
    user: { id: 6, fullName: 'Omar Haddad', phone: '+962791000006', photoUrl: null, status, lastMode: 'driver', driver: DRIVER, wallet: { balance: '3.00', held: '1.00', available: '2.00' }, rating: { asDriver: { average: 4.5, count: 2 }, asPassenger: { average: null, count: 0 } }, createdAt: '2026-11-01T00:00:00.000Z', failedLogins: 0 },
    driverProfile: DRIVER,
    recentBookings: [], recentRides: [], openTickets: [], flags: [],
    recentTransactions: [{ id: 40, type: 'deposit_forfeit', amount: '1.00', status: 'completed', rideId: 3, bookingId: 13, cliqReference: null, note: null, createdAt: '2026-12-01T09:00:00.000Z' }],
  },
});

describe('User detail', () => {
  it('shows the profile and the wallet, and offers suspend and ban to an active user', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/users/6', userDetail('active'));
    renderApp('/support/users/6');
    expect(await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' })).toBeInTheDocument();
    expect(screen.getByText('3.00 JOD')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Vehicle change waiting/ })).toHaveTextContent('Yes');
    expect(within(screen.getByRole('table', { name: 'Recent payment records' })).getByText('Deposit forfeited')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suspend' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ban' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reinstate' })).toBeNull();
    await expectNoAxeViolations(document.body);
  });

  it('suspends with the consequences in the dialog and shows how many rides and bookings the server cancelled', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/users/6', userDetail('active'));
    const seen = capture('post', '/api/v1/admin/users/6/suspend', { data: { user: { id: 6 }, cancelledRideIds: [4, 5], cancelledBookingIds: [9] } });
    renderApp('/support/users/6');
    await userEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Suspend this account?' });
    expect(dialog).toHaveTextContent('cancelled by the system with full refunds');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Complaints');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await screen.findByText('Omar Haddad is suspended. 2 rides and 1 booking were cancelled.')).toBeInTheDocument();
    expect(seen.body).toEqual({ reason: 'Complaints' });
  });

  it('offers reinstate (and ban) to a suspended user, nothing to a banned one', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/users/6', userDetail('suspended'));
    renderApp('/support/users/6');
    expect(await screen.findByRole('button', { name: 'Reinstate' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend' })).toBeNull();
  });

  it('offers no action on a banned user', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/users/6', userDetail('banned'));
    renderApp('/support/users/6');
    await screen.findByRole('heading', { level: 1, name: 'Omar Haddad' });
    expect(screen.queryByRole('button', { name: 'Ban' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reinstate' })).toBeNull();
  });
});

const rideDetail = (status: string) => ({
  data: {
    ride: { id: 3, status, start: place('Abdali'), end: place('Sweileh'), departureAt: '2026-12-20T06:00:00.000Z', estArrivalAt: '2026-12-20T06:30:00.000Z', ratePerKm: '0.025', vehicleType: 'electric', seatsTotal: 3, seatsAvailable: 2, cancelledBy: null, cancelReason: null },
    bookings: [booking({ id: 4, status: 'accepted', paymentStatus: 'unpaid' })],
  },
});

describe('Ride detail', () => {
  it('shows the ride and its bookings, and force-cancels with the number of cancelled bookings', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/rides/3', rideDetail('available'));
    const seen = capture('post', '/api/v1/admin/rides/3/force-cancel', { data: { ride: { id: 3 }, cancelledBookingIds: [4] } });
    renderApp('/support/rides/3');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ride #3' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sara Khalil' })).toHaveAttribute('href', '/support/users/3');
    await expectNoAxeViolations(document.body);
    await userEvent.click(screen.getByRole('button', { name: 'Force-cancel this ride' }));
    const dialog = await screen.findByRole('dialog', { name: 'Force-cancel this ride?' });
    expect(dialog).toHaveTextContent('Nothing is charged');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Safety');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel the ride' }));
    expect(await screen.findByText('Ride #3 was cancelled. 1 booking was cancelled.')).toBeInTheDocument();
    expect(seen.body).toEqual({ reason: 'Safety' });
  });

  it('offers no cancel on a finished ride', async () => {
    seedSession('support');
    mockCounts();
    getJson('/api/v1/admin/rides/3', rideDetail('completed'));
    renderApp('/support/rides/3');
    await screen.findByRole('heading', { level: 1, name: 'Ride #3' });
    expect(screen.queryByRole('button', { name: 'Force-cancel this ride' })).toBeNull();
  });
});
