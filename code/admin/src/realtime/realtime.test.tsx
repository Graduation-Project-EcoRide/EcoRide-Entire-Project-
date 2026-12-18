import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, mockCounts, seedSession } from '../test/auth';
import { lastSocket, sockets } from '../test/fakeSocket';
import { mockError, mockJson } from '../test/mockApi';
import { COUNTS_PATH, recordRequests } from '../test/requests';

const home = () => screen.findByRole('heading', { level: 1, name: 'Home' });
const link = (name: string) => within(screen.getByRole('navigation', { name: 'Main menu' })).getByRole('link', { name });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the connection', () => {
  it('is made once a session is open (not before), with the admin token', async () => {
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(sockets).toHaveLength(0);
    const token = seedSession('finance');
    renderApp('/');
    await home();
    expect(sockets.length).toBeGreaterThan(0);
    expect(lastSocket().tokens).toEqual([token]);
  });

  it('is closed when the admin logs out, and the closed connection shows nothing any more', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    act(() => {
      socket.open();
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Account menu/ }));
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    expect(socket.closed).toBe(true);
    act(() => {
      socket.serverEmit('admin:topup_submitted', { transactionId: 1, userId: 2, amount: '5.00' });
    });
    expect(screen.queryByText('New top-up')).not.toBeInTheDocument();
  });
});

describe('an event from the server', () => {
  it('moves the badge of the queue at once, and shows a toast with a way to the queue', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    act(() => {
      socket.open();
    });
    expect(link('Top-ups')).not.toHaveAccessibleDescription(/waiting/);

    mockCounts({ pendingTopups: 2, overdueTopups: 1 });
    act(() => {
      socket.serverEmit('admin:topup_submitted', { transactionId: 34, userId: 12, amount: '10.00' });
    });
    await waitFor(() => {
      expect(link('Top-ups')).toHaveAccessibleDescription('2 waiting, 1 overdue');
    });
    expect(await screen.findByText('New top-up')).toBeInTheDocument();
    expect(screen.getByText(/10\.00 JOD from user #12 is waiting for a decision\./)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Top-ups' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/finance/topups');
  });

  it('refreshes the queue the event is about (the oldest waiting on the home page), and only that one', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    act(() => {
      socket.open();
    });
    await wait(150); // let the first loads settle
    const requests = recordRequests();
    act(() => {
      socket.serverEmit('admin:withdrawal_requested', { transactionId: 35, userId: 12, amount: '4.00' });
    });
    await waitFor(() => {
      expect(requests.count('/api/v1/admin/finance/withdrawals')).toBe(1);
    });
    expect(requests.count('/api/v1/admin/finance/topups')).toBe(0);
    expect(requests.count(COUNTS_PATH)).toBe(1);
  });

  it('shows the toast of a driver application to Verification, and the badge', async () => {
    seedSession('verification');
    renderApp('/');
    await home();
    mockCounts({ pendingVerificationItems: 1 });
    act(() => {
      lastSocket().serverEmit('admin:verification_item', { driverId: 5, kind: 'application' });
    });
    expect(await screen.findByText('New driver application')).toBeInTheDocument();
    await waitFor(() => {
      expect(link('Driver verification')).toHaveAccessibleDescription('1 waiting');
    });
  });

  it('shows a high-priority ticket as such to Support', async () => {
    seedSession('support');
    renderApp('/');
    await home();
    mockCounts({ openTickets: 4 });
    act(() => {
      lastSocket().serverEmit('admin:ticket', { ticketId: 9, category: 'cash_dispute', priority: 'high' });
    });
    expect(await screen.findByText('New high-priority support ticket')).toBeInTheDocument();
    expect(screen.getByText(/Cash payment dispute \(ticket #9\)\./)).toBeInTheDocument();
    await waitFor(() => {
      expect(link('Support tickets')).toHaveAccessibleDescription('4 waiting');
    });
  });

  it('admin:counts refreshes the counts and shows no toast', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    await wait(150);
    const requests = recordRequests();
    mockCounts({ pendingWithdrawals: 3 });
    act(() => {
      lastSocket().serverEmit('admin:counts', { pendingWithdrawals: 3 });
    });
    await waitFor(() => {
      expect(link('Withdrawals')).toHaveAccessibleDescription('3 waiting');
    });
    expect(requests.count(COUNTS_PATH)).toBe(1);
    expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
  });

  it('still refreshes the data when the payload is not what the backend documents, but shows no toast', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    await wait(150);
    const requests = recordRequests();
    act(() => {
      lastSocket().serverEmit('admin:topup_submitted', { nope: true });
    });
    await waitFor(() => {
      expect(requests.count(COUNTS_PATH)).toBe(1);
    });
    expect(screen.queryByText('New top-up')).not.toBeInTheDocument();
  });

  it('does nothing for the SOS event (roadmap AD6): it is not even listened to', async () => {
    seedSession('support');
    renderApp('/');
    await home();
    await wait(150);
    const requests = recordRequests();
    act(() => {
      lastSocket().serverEmit('admin:sos', { ticketId: 1, userId: 2, rideId: 3, bookingId: 4, location: null });
    });
    await wait(300);
    expect(requests.all()).toEqual([]);
  });
});

describe('losing and regaining the connection', () => {
  it('says so while it is lost, and fetches all the data again when it is back (events missed meanwhile are not replayed)', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    act(() => {
      socket.open();
    });
    await wait(200);
    const requests = recordRequests();
    expect(requests.count(COUNTS_PATH)).toBe(0); // the first connection fetches nothing: the screens just loaded
    expect(screen.queryByText('Live updates paused. Reconnecting…')).not.toBeInTheDocument();

    act(() => {
      socket.drop();
    });
    expect(await screen.findByText('Live updates paused. Reconnecting…')).toBeInTheDocument();

    mockCounts({ pendingTopups: 5 }); // something arrived while the connection was down
    act(() => {
      socket.open();
    });
    await waitFor(() => {
      expect(link('Top-ups')).toHaveAccessibleDescription('5 waiting');
    });
    expect(requests.count('/api/v1/admin/finance/topups')).toBe(1);
    expect(requests.count('/api/v1/admin/finance/withdrawals')).toBe(1);
    expect(screen.queryByText('Live updates paused. Reconnecting…')).not.toBeInTheDocument();
  });

  it('keeps the session when the server is merely unreachable', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    await wait(150);
    const requests = recordRequests();
    act(() => {
      lastSocket().refuse('xhr poll error');
    });
    expect(await screen.findByText('Live updates paused. Reconnecting…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(requests.count('/api/v1/admin/me')).toBe(0); // no reason to ask who is signed in
  });

  it('reconnects by itself when the server closed the connection (Socket.io does not in that case)', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    act(() => {
      socket.open();
      socket.drop('io server disconnect');
    });
    await waitFor(() => {
      expect(socket.connectCalls).toBe(1);
    }, { timeout: 4000 });
  });
});

describe('a refused token (roadmap A3, step 1)', () => {
  it('ends the session when the server confirms that the token is revoked', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    mockError('get', '/api/v1/admin/me', 401, 'UNAUTHENTICATED');
    act(() => {
      socket.refuse('UNAUTHENTICATED');
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
    expect(socket.closed).toBe(true);
  });

  it('keeps the session when the token was only replaced (a password change), and reconnects with the new one', async () => {
    seedSession('finance');
    renderApp('/');
    await home();
    const socket = lastSocket();
    mockJson('get', '/api/v1/admin/me', 200, { data: { id: 3, fullName: 'Finance Admin', username: 'finance', role: 'finance' } });
    act(() => {
      socket.refuse('UNAUTHENTICATED');
    });
    await waitFor(() => {
      expect(socket.connectCalls).toBe(1);
    }, { timeout: 4000 });
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });
});
