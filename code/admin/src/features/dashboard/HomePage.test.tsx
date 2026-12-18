import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockCounts, renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { ticket, topup, verificationItem, withdrawal } from '../../test/fixtures';
import { mockError, mockJson } from '../../test/mockApi';
import { recordRequests } from '../../test/requests';

const PAGE = { page: 1, pageSize: 1, hasMore: false };
const card = async (title: string) => within(await screen.findByRole('region', { name: title }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Finance: the top-ups come first, and what is late comes before everything', () => {
  it('shows both queues with their counts, the overdue ones, the oldest waiting and a way in', async () => {
    seedSession('finance');
    mockCounts({ pendingTopups: 3, overdueTopups: 2, pendingWithdrawals: 1 });
    mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [topup(1, 300), topup(2, 10), topup(3, 5)] });
    mockJson('get', '/api/v1/admin/finance/withdrawals', 200, { data: [withdrawal(7, 30)] });
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.getByText('Welcome, Finance Admin.')).toBeInTheDocument();

    const topups = await card('Top-ups waiting');
    expect(await topups.findByText('3')).toBeInTheDocument();
    expect(topups.getByText('2 overdue')).toBeInTheDocument();
    expect(await topups.findByText(/Oldest waiting since .+ \(5 h\)/)).toBeInTheDocument();
    expect(topups.getByText('Target: a decision within 4 hours, between 09:00 and 21:00.')).toBeInTheDocument();
    expect(topups.getByRole('link', { name: 'Open Top-ups' })).toHaveAttribute('href', '/finance/topups');

    const withdrawals = await card('Withdrawals waiting');
    expect(await withdrawals.findByText('1')).toBeInTheDocument();
    expect(await withdrawals.findByText(/Oldest waiting since .+ \(30 min\)/)).toBeInTheDocument();
    expect(withdrawals.queryByText(/overdue/)).not.toBeInTheDocument(); // withdrawals have no target
    expect(withdrawals.getByRole('link', { name: 'Open Withdrawals' })).toHaveAttribute('href', '/finance/withdrawals');
  });

  it('puts the warning about overdue top-ups before the cards', async () => {
    seedSession('finance');
    mockCounts({ pendingTopups: 2, overdueTopups: 2 });
    mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [topup(1, 400), topup(2, 300)] });
    renderApp('/');
    const alert = await screen.findByText('2 top-ups are past the 4-hour target. Decide them first.');
    const firstCard = await screen.findByRole('region', { name: 'Top-ups waiting' });
    expect(alert.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says "1 top-up is past the target" in the singular, and shows no warning when nothing is late', async () => {
    seedSession('finance');
    mockCounts({ pendingTopups: 1, overdueTopups: 1 });
    mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [topup(1, 250)] });
    renderApp('/');
    expect(await screen.findByText('1 top-up is past the 4-hour target. Decide it first.')).toBeInTheDocument();
  });

  it('shows no warning when no top-up is late', async () => {
    seedSession('finance');
    mockCounts({ pendingTopups: 1, overdueTopups: 0 });
    mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [topup(1, 20)] });
    renderApp('/');
    await card('Top-ups waiting');
    expect(screen.queryByText(/past the 4-hour target/)).not.toBeInTheDocument();
  });

  it('says that nothing is waiting when the queues are empty', async () => {
    seedSession('finance');
    renderApp('/');
    for (const title of ['Top-ups waiting', 'Withdrawals waiting']) {
      const c = await card(title);
      expect(await c.findByText('0')).toBeInTheDocument();
      expect(c.getByText('Nothing is waiting.')).toBeInTheDocument();
    }
  });
});

describe('the other roles', () => {
  it('Verification: the driver items waiting, the oldest, and a way to the queue', async () => {
    seedSession('verification');
    mockCounts({ pendingVerificationItems: 2 });
    mockJson('get', '/api/v1/admin/verification/items', 200, { data: [verificationItem(5, 90)], meta: PAGE });
    renderApp('/');
    const c = await card('Driver applications waiting');
    expect(await c.findByText('2')).toBeInTheDocument();
    expect(await c.findByText(/Oldest waiting since .+ \(1 h 30 min\)/)).toBeInTheDocument();
    expect(c.getByText('New applications, renewals and vehicle changes.')).toBeInTheDocument();
    expect(c.getByRole('link', { name: 'Open Driver verification' })).toHaveAttribute('href', '/verification');
  });

  it('Support: the open tickets, the disputes among them, and the next ticket (high priority first)', async () => {
    seedSession('support');
    mockCounts({ openTickets: 5, openDisputes: 2 });
    mockJson('get', '/api/v1/admin/support/tickets', 200, { data: [ticket(9, 2 * 24 * 60 + 180, { priority: 'high' })], meta: PAGE });
    renderApp('/');
    const c = await card('Open support tickets');
    expect(await c.findByText('5')).toBeInTheDocument();
    expect(await c.findByText(/Next ticket \(high priority first\), waiting since .+ \(2 days 3 h\)/)).toBeInTheDocument();
    expect(c.getByText('2 of them are disputes (cash or no-show).')).toBeInTheDocument();
    expect(c.getByRole('link', { name: 'Open Support tickets' })).toHaveAttribute('href', '/support/tickets');
    expect(screen.queryByText(/SOS|emergency/i)).not.toBeInTheDocument(); // roadmap AD6
  });

  it('Super Admin: no queue to work through, so a shortcut to each of its modules', async () => {
    seedSession('super_admin');
    renderApp('/');
    for (const [title, text, href] of [
      ['Admins', 'Create and deactivate admin accounts.', '/super/admins'],
      ['Settings', 'Rates, commission, driver minimum balance and match radius.', '/super/settings'],
      ['Maintenance broadcasts', 'Announce planned maintenance to every user.', '/super/broadcasts'],
      ['Audit log', 'Every admin action, newest first.', '/super/audit-log'],
      ['Reports', 'Revenue, active users, completed rides and carbon reduction.', '/reports'],
    ] as const) {
      const c = await card(title);
      expect(c.getByText(text)).toBeInTheDocument();
      expect(c.getByRole('link', { name: `Open ${title}` })).toHaveAttribute('href', href);
    }
  });

  it('a card leads to its page', async () => {
    seedSession('finance');
    renderApp('/');
    const c = await card('Top-ups waiting');
    await userEvent.setup().click(c.getByRole('link', { name: 'Open Top-ups' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Top-ups' })).toBeInTheDocument();
  });
});

describe('each role reads only its own queues (the server would refuse the others)', () => {
  const OTHERS = {
    topups: '/api/v1/admin/finance/topups',
    withdrawals: '/api/v1/admin/finance/withdrawals',
    verification: '/api/v1/admin/verification/items',
    tickets: '/api/v1/admin/support/tickets',
  };
  it.each([
    ['finance', ['topups', 'withdrawals']],
    ['verification', ['verification']],
    ['support', ['tickets']],
    ['super_admin', []],
  ] as const)('%s asks for %j and nothing else', async (role, own) => {
    seedSession(role);
    const requests = recordRequests();
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await wait(300);
    for (const [name, path] of Object.entries(OTHERS)) {
      expect(requests.count(path) > 0, `${role} asked for ${name}`).toBe((own as readonly string[]).includes(name));
    }
  });
});

describe('when something fails', () => {
  it('shows the server’s reason when the counts cannot be loaded, and Try again loads them', async () => {
    seedSession('finance');
    mockError('get', '/api/v1/admin/dashboard/counts', 500, 'INTERNAL_ERROR', 'Something went wrong');
    renderApp('/');
    // a server error is retried twice (with a growing pause) before the error is shown
    expect(await screen.findByRole('alert', {}, { timeout: 8000 })).toHaveTextContent('The server had an error.');
    mockCounts({ pendingWithdrawals: 4 });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    const c = await card('Withdrawals waiting');
    expect(await c.findByText('4')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('keeps the card and shows a dash when only the oldest waiting cannot be loaded', async () => {
    seedSession('finance');
    mockCounts({ pendingTopups: 2 });
    mockError('get', '/api/v1/admin/finance/topups', 500, 'INTERNAL_ERROR');
    renderApp('/');
    const c = await card('Top-ups waiting');
    expect(await c.findByText('2')).toBeInTheDocument();
    await waitFor(
      () => {
        expect(c.getByText('—', { selector: 'p' })).toBeInTheDocument();
      },
      { timeout: 8000 },
    );
    expect(c.getByRole('link', { name: 'Open Top-ups' })).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it.each(['finance', 'verification', 'support', 'super_admin'] as const)('the home page of %s has no axe violations', async (role) => {
    seedSession(role);
    mockCounts({ pendingTopups: 2, overdueTopups: 1, pendingWithdrawals: 1, pendingVerificationItems: 1, openTickets: 2, openDisputes: 1 });
    mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [topup(1, 300), topup(2, 20)] });
    mockJson('get', '/api/v1/admin/finance/withdrawals', 200, { data: [withdrawal(7, 30)] });
    mockJson('get', '/api/v1/admin/verification/items', 200, { data: [verificationItem(5, 90)], meta: PAGE });
    mockJson('get', '/api/v1/admin/support/tickets', 200, { data: [ticket(9, 60)], meta: PAGE });
    const { container } = renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await wait(400); // the cards fill in
    await expectNoAxeViolations(container);
  });
});
