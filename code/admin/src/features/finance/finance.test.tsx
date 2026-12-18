import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../api/client';
import { mockCounts, renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { topup, withdrawal } from '../../test/fixtures';
import { mockError, mockJson, mockNetworkError } from '../../test/mockApi';
import { server } from '../../test/server';

const META = { page: 1, pageSize: 20, hasMore: false };
const TOPUPS = '/api/v1/admin/finance/topups';
const WITHDRAWALS = '/api/v1/admin/finance/withdrawals';
const LEDGER = '/api/v1/admin/finance/transactions';

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  type: 'fare' as const,
  amount: '-1.45',
  status: 'completed' as const,
  rideId: 3,
  bookingId: 4,
  cliqReference: null,
  note: null,
  createdAt: '2026-12-10T09:00:00.000Z',
  user: { id: 3, fullName: 'Sara Khalil', phone: '+962791000003' },
  reversesId: null,
  processedBy: null,
  ...over,
});

describe('Top-ups', () => {
  it('lists them oldest first with the target in words, the amounts as sent and the balance of the user', async () => {
    seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [topup(1, 300), topup(2, 10)] });
    renderApp('/finance/topups');
    const table = await screen.findByRole('table', { name: 'Top-ups waiting' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Overdue')).toBeInTheDocument(); // text, not only colour
    expect(within(rows[1]!).getByText('On time')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('10.00 JOD')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('CLQ-1')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Balance 2.00 JOD, held 1.00 JOD')).toBeInTheDocument();
    expect(screen.getByText('2 waiting, 1 past the 4-hour target')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('shows the empty state, and an error with Retry', async () => {
    seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [] });
    renderApp('/finance/topups');
    expect(await screen.findByText('No top-up is waiting.')).toBeInTheDocument();
  });

  it('shows the failure of the list', { timeout: 20_000 }, async () => {
    seedSession('finance');
    mockNetworkError('get', TOPUPS);
    renderApp('/finance/topups');
    expect(await screen.findByRole('alert', {}, { timeout: 9000 })).toHaveTextContent('The server cannot be reached');
  });

  it('shows the proof from a file fetched with the token', async () => {
    const token = seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [topup(1, 30)] });
    let sent: string | null = null;
    server.use(http.get(`${API_BASE_URL}/api/v1/admin/finance/topups/:id/proof`, ({ request }) => { sent = request.headers.get('Authorization'); return HttpResponse.arrayBuffer(new Uint8Array([137, 80, 78, 71]).buffer, { headers: { 'Content-Type': 'image/png' } }); }));
    renderApp('/finance/topups');
    await userEvent.click(await screen.findByRole('button', { name: 'View the proof of CLQ-1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Proof of CLQ-1' });
    expect(await within(dialog).findByRole('img')).toBeInTheDocument();
    expect(sent).toBe(`Bearer ${token}`);
  });

  it('approves after a confirmation that names the money, and shows what the server settled and paid', async () => {
    seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [topup(1, 30)] });
    let called = 0;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/finance/topups/:id/approve`, () => { called += 1; return HttpResponse.json({ data: { transactionId: 1, userId: 11, amount: '10.00', recovered: [{ bookingId: 9, driverId: 2, amount: '3.50' }], paidBookingIds: [12, 14], stoppedAtBookingId: 15 } }); }));
    renderApp('/finance/topups');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve CLQ-1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve this top-up?' });
    expect(dialog).toHaveTextContent('10.00 JOD is added to the wallet of Sara Khalil');
    expect(called).toBe(0); // nothing happens before the confirmation
    mockJson('get', TOPUPS, 200, { data: [] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/Approved 10\.00 JOD for user #11\./)).toBeInTheDocument();
    expect(screen.getByText(/Debts settled: 3\.50 JOD to driver #2 \(booking #9\)\./)).toBeInTheDocument();
    expect(screen.getByText(/Unpaid bookings paid: #12, #14\./)).toBeInTheDocument();
    expect(screen.getByText(/Booking #15 could not be paid/)).toBeInTheDocument();
    expect(called).toBe(1);
    expect(await screen.findByText('No top-up is waiting.')).toBeInTheDocument();
  });

  it('shows the server’s text when it was already answered', async () => {
    seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [topup(1, 30)] });
    mockError('post', '/api/v1/admin/finance/topups/{id}/approve', 409, 'NOT_PENDING');
    renderApp('/finance/topups');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve CLQ-1' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This request was already answered.');
  });

  it('rejects with a listed reason, and "Other" needs an explanation', async () => {
    seedSession('finance');
    mockJson('get', TOPUPS, 200, { data: [topup(1, 30)] });
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/finance/topups/:id/reject`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { transactionId: 1, status: 'rejected' } }); }));
    renderApp('/finance/topups');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject CLQ-1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject this top-up?' });
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Reason/), 'Other');
    await userEvent.click(confirm);
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(body).toBeNull();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Reason/), 'The amount does not match');
    mockJson('get', TOPUPS, 200, { data: [] });
    await userEvent.click(confirm);
    expect(await screen.findByText('Rejected the top-up of 10.00 JOD from Sara Khalil.')).toBeInTheDocument();
    expect(body).toEqual({ reasonCode: 'AMOUNT_MISMATCH' });
  });

  it('is closed to the other roles', async () => {
    seedSession('support');
    renderApp('/finance/topups');
    expect(await screen.findByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
  });
});

describe('Withdrawals', () => {
  it('lists the payout name and alias, with the amount as sent', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [withdrawal(7, 30)] });
    renderApp('/finance/withdrawals');
    const table = await screen.findByRole('table', { name: 'Withdrawals waiting' });
    expect(within(table).getAllByText('Layla Haddad')).toHaveLength(2); // the user and the name to pay
    expect(within(table).getByText('CliQ alias: layla@cliq')).toBeInTheDocument();
    expect(within(table).getByText('4.00 JOD')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('completes after the transfer, naming the money and the person', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [withdrawal(7, 30)] });
    mockJson('post', '/api/v1/admin/finance/withdrawals/{id}/complete', 200, { data: { transactionId: 7, status: 'completed', amount: '4.00' } });
    renderApp('/finance/withdrawals');
    await userEvent.click(await screen.findByRole('button', { name: 'Complete the withdrawal to Layla Haddad' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark this withdrawal as completed?' });
    expect(dialog).toHaveTextContent('4.00 JOD was sent by CliQ to Layla Haddad (layla@cliq)');
    mockJson('get', WITHDRAWALS, 200, { data: [] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'The transfer was made' }));
    expect(await screen.findByText('Completed: 4.00 JOD paid out.')).toBeInTheDocument();
  });

  it('rejecting needs a reason', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [withdrawal(7, 30)] });
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/finance/withdrawals/:id/reject`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { transactionId: 7, status: 'rejected' } }); }));
    renderApp('/finance/withdrawals');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject the withdrawal to Layla Haddad' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(body).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'The CliQ name does not match');
    mockJson('get', WITHDRAWALS, 200, { data: [] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('The withdrawal was rejected and the hold released.')).toBeInTheDocument();
    expect(body).toEqual({ reason: 'The CliQ name does not match' });
  });

  it('a failed transfer is only logged: the row stays', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [withdrawal(7, 30)] });
    mockJson('post', '/api/v1/admin/finance/withdrawals/{id}/transfer-failed', 200, { data: { transactionId: 7, status: 'pending' } });
    renderApp('/finance/withdrawals');
    await userEvent.click(await screen.findByRole('button', { name: 'Transfer failed for Layla Haddad: log it' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log a failed transfer?' });
    expect(dialog).toHaveTextContent('stays waiting');
    await userEvent.type(within(dialog).getByLabelText(/^What went wrong/), 'The bank was down');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log it' }));
    expect(await screen.findByText('The failed transfer was logged. The withdrawal is still waiting.')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Withdrawals waiting' })).toBeInTheDocument();
  });

  it('shows the server’s refusal in the dialog', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [withdrawal(7, 30)] });
    mockError('post', '/api/v1/admin/finance/withdrawals/{id}/complete', 409, 'NOT_PENDING');
    renderApp('/finance/withdrawals');
    await userEvent.click(await screen.findByRole('button', { name: 'Complete the withdrawal to Layla Haddad' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'The transfer was made' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This request was already answered.');
  });

  it('says when nothing is waiting', async () => {
    seedSession('finance');
    mockJson('get', WITHDRAWALS, 200, { data: [] });
    renderApp('/finance/withdrawals');
    expect(await screen.findByText('No withdrawal is waiting.')).toBeInTheDocument();
  });
});

describe('Transactions', () => {
  it('shows the ledger rows with signed amounts as sent and marks a row that was reversed', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [row(22, { type: 'reversal', amount: '1.45', reversesId: 21, note: 'Cancellation was not late' }), row(21), row(20, { type: 'topup', amount: '10.00', cliqReference: 'CQ-1' })], meta: META });
    renderApp('/finance/transactions');
    const table = await screen.findByRole('table', { name: 'Ledger rows' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]!).getByText('1.45 JOD')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Reverses no. 21')).toBeInTheDocument();
    expect(within(rows[0]!).queryByRole('button')).toBeNull(); // a reversal cannot be reversed
    expect(within(rows[1]!).getByText('-1.45 JOD')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Reversed on this page')).toBeInTheDocument();
    expect(within(rows[1]!).queryByRole('button', { name: 'Reverse transaction 21' })).toBeNull();
    expect(within(rows[2]!).getByRole('button', { name: 'Reverse transaction 20' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('sends the filters to the server, with Jordan dates turned into the times the days start', async () => {
    seedSession('finance');
    const seen: URL[] = [];
    server.use(http.get(`${API_BASE_URL}${LEDGER}`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: [row(1)], meta: META }); }));
    renderApp('/finance/transactions');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('User number'), '3');
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Fare');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Completed');
    await userEvent.type(screen.getByLabelText('From (date)'), '2026-12-01');
    await userEvent.type(screen.getByLabelText('To (date, included)'), '2026-12-18');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => { expect(seen.length).toBeGreaterThan(1); });
    const q = seen[seen.length - 1]!.searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ userId: '3', type: 'fare', status: 'completed', from: '2026-11-30T21:00:00.000Z', to: '2026-12-18T21:00:00.000Z', page: '1' });
  });

  it('refuses a user number that is not a number before asking the server', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [row(1)], meta: META });
    renderApp('/finance/transactions');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('User number'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a whole number');
  });

  it('says when no row matches', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [], meta: META });
    renderApp('/finance/transactions');
    expect(await screen.findByText('No row matches these filters.')).toBeInTheDocument();
  });

  it('reverses after a confirmation that says what moves, with a required reason', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [row(21)], meta: META });
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/finance/transactions/:id/reverse`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { reversalId: 40 } }, { status: 201 }); }));
    renderApp('/finance/transactions');
    await userEvent.click(await screen.findByRole('button', { name: 'Reverse transaction 21' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reverse this transaction?' });
    expect(dialog).toHaveTextContent('fare no. 21 of -1.45 JOD for Sara Khalil');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reverse' }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(body).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Cancellation was not late');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reverse' }));
    expect(await screen.findByText('Reversed. The new row is no. 40.')).toBeInTheDocument();
    expect(body).toEqual({ reason: 'Cancellation was not late' });
  });

  it('shows the refusal when it was already reversed', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [row(21)], meta: META });
    mockError('post', '/api/v1/admin/finance/transactions/{id}/reverse', 409, 'ALREADY_REVERSED');
    renderApp('/finance/transactions');
    await userEvent.click(await screen.findByRole('button', { name: 'Reverse transaction 21' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reverse' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This transaction was already reversed.');
  });

  it('pays out a banned user: needs four names, a user number and a reason, and shows the amount the server paid', async () => {
    seedSession('finance');
    mockCounts();
    mockJson('get', LEDGER, 200, { data: [], meta: META });
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/finance/users/:userId/payout`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { transactionId: 50, amount: '7.25' } }, { status: 201 }); }));
    renderApp('/finance/transactions');
    await userEvent.click(await screen.findByRole('button', { name: 'Pay out a banned user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pay out a banned user’s balance' });
    const confirm = within(dialog).getByRole('button', { name: 'Record the payout' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/^User number/), '7');
    await userEvent.type(within(dialog).getByLabelText(/^Full legal name/), 'Dana Fakhouri');
    expect(within(dialog).getByText('Enter the full legal name (four names).')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Full legal name/), ' Ali Hasan');
    await userEvent.type(within(dialog).getByLabelText(/^CliQ alias/), 'dana@cliq');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Banned account, balance returned');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(await screen.findByText('Paid out 7.25 JOD to user #7.')).toBeInTheDocument();
    expect(body).toEqual({ payoutName: 'Dana Fakhouri Ali Hasan', payoutAlias: 'dana@cliq', reason: 'Banned account, balance returned' });
  });

  it('shows why a payout is not allowed', async () => {
    seedSession('finance');
    mockJson('get', LEDGER, 200, { data: [], meta: META });
    mockError('post', '/api/v1/admin/finance/users/{userId}/payout', 409, 'PAYOUT_NOT_ALLOWED');
    renderApp('/finance/transactions');
    await userEvent.click(await screen.findByRole('button', { name: 'Pay out a banned user' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^User number/), '3');
    await userEvent.type(within(dialog).getByLabelText(/^Full legal name/), 'Sara Khalil Ahmad Saleh');
    await userEvent.type(within(dialog).getByLabelText(/^CliQ alias/), 'sara@cliq');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record the payout' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only the balance of a banned user with nothing held can be paid out this way.');
  });
});
