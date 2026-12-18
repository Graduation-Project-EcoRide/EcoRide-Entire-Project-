import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL, getAuthToken } from '../../api/client';
import { renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { mockError, mockJson } from '../../test/mockApi';
import { server } from '../../test/server';
import { makeToken } from '../../test/token';
import { TOKEN_STORAGE_KEY } from './tokenStorage';

async function openAccountMenu(item: string) {
  const user = userEvent.setup();
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(screen.getByRole('button', { name: /Account menu/ }));
  await user.click(await screen.findByRole('button', { name: item }));
  return user;
}

describe('the account menu', () => {
  it('offers the three account actions, enabled', async () => {
    seedSession('support');
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await user.click(screen.getByRole('button', { name: /Account menu/ }));
    for (const name of ['Change my password', 'Log out', 'Log out everywhere']) expect(await screen.findByRole('button', { name })).toBeEnabled();
  });
});

describe('the account panel', () => {
  it('opens and closes like a disclosure: aria-expanded follows it, a second click closes it, Escape closes it', async () => {
    seedSession('support');
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    const toggle = screen.getByRole('button', { name: /Account menu/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('button', { name: 'Change my password' })).toBeVisible();
    await user.click(toggle);
    await waitFor(() => { expect(toggle).toHaveAttribute('aria-expanded', 'false'); });
    await user.click(toggle);
    await screen.findByRole('button', { name: 'Log out' });
    await user.keyboard('{Escape}');
    await waitFor(() => { expect(toggle).toHaveAttribute('aria-expanded', 'false'); });
  });

  it('closes itself when an action is chosen', async () => {
    seedSession('support');
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    expect(screen.getByRole('dialog', { name: 'Change my password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Account menu/ })).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Escape}');
  });
});

describe('change my password', () => {
  const fill = async (user: ReturnType<typeof userEvent.setup>, current: string, next: string, again = next) => {
    const dialog = screen.getByRole('dialog', { name: 'Change my password' });
    await user.type(within(dialog).getByLabelText('Current password'), current);
    await user.type(within(dialog).getByLabelText('New password'), next);
    await user.type(within(dialog).getByLabelText('Repeat the new password'), again);
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }));
    return dialog;
  };

  it('shows the password rules, as the server states them', async () => {
    seedSession('support');
    renderApp('/');
    await openAccountMenu('Change my password');
    expect(screen.getByText('At least 8 characters, with at least one letter and one digit. At most 64 characters.')).toBeInTheDocument();
  });

  it('changes the password: sends both, swaps the token (the old one is dead), keeps the session and says so', async () => {
    const oldToken = seedSession('support');
    const newToken = makeToken({ role: 'support', expiresInSec: 8 * 3600 + 5 });
    const bodies: unknown[] = [];
    const tokensSeen: (string | null)[] = [];
    server.use(
      http.post(`${API_BASE_URL}/api/v1/admin/me/password`, async ({ request }) => {
        bodies.push(await request.json());
        tokensSeen.push(request.headers.get('Authorization'));
        return HttpResponse.json({ data: { token: newToken, expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString() } });
      }),
    );
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    await fill(user, 'Test@1234', 'NewPass123');
    expect(await screen.findByText('Your password was changed. Your other sessions ended.')).toBeInTheDocument();
    expect(bodies).toEqual([{ currentPassword: 'Test@1234', newPassword: 'NewPass123' }]);
    expect(tokensSeen).toEqual([`Bearer ${oldToken}`]);
    expect(getAuthToken()).toBe(newToken);
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe(newToken);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument(); // still signed in
    expect(screen.getByRole('button', { name: 'Close this message' })).toBeInTheDocument(); // the toast's close button has a name
  });

  it('checks the form before it calls the server: rules, the two new passwords, and a different password', async () => {
    seedSession('support');
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    await fill(user, 'Test@1234', 'short');
    expect(await screen.findByText('The password needs at least 8 characters')).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    await user.clear(within(dialog).getByLabelText('New password'));
    await user.clear(within(dialog).getByLabelText('Repeat the new password'));
    await user.type(within(dialog).getByLabelText('New password'), 'NewPass123');
    await user.type(within(dialog).getByLabelText('Repeat the new password'), 'NewPass124');
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('The two new passwords are not the same.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('New password'));
    await user.clear(within(dialog).getByLabelText('Repeat the new password'));
    await user.type(within(dialog).getByLabelText('New password'), 'Test@1234');
    await user.type(within(dialog).getByLabelText('Repeat the new password'), 'Test@1234');
    await user.click(within(dialog).getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('The new password must be different from the current one.')).toBeInTheDocument();
  });

  it('puts a wrong current password under that field and stays open and signed in', async () => {
    seedSession('support');
    mockError('post', '/api/v1/admin/me/password', 422, 'INVALID_PASSWORD', 'The current password is wrong.');
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    await fill(user, 'Wrong1234', 'NewPass123');
    expect(await screen.findByText('The current password is wrong.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(getAuthToken()).not.toBeNull();
  });

  it('shows any other refusal of the server in the dialog', async () => {
    seedSession('support');
    mockError('post', '/api/v1/admin/me/password', 429, 'RATE_LIMITED');
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    const dialog = await fill(user, 'Test@1234', 'NewPass123');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many requests.');
  });

  it('starts empty every time it opens', async () => {
    seedSession('support');
    renderApp('/');
    const user = await openAccountMenu('Change my password');
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Current password'), 'typed');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Account menu/ }));
    await user.click(await screen.findByRole('button', { name: 'Change my password' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Current password')).toHaveValue('');
  });

  it('has no axe violations', async () => {
    seedSession('support');
    renderApp('/');
    await openAccountMenu('Change my password');
    await expectNoAxeViolations(document.body);
  });
});

describe('log out everywhere', () => {
  it('asks first, says what happens, and does nothing when cancelled', async () => {
    seedSession('finance');
    let called = 0;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/admin/auth/logout-all`, () => {
        called += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/');
    const user = await openAccountMenu('Log out everywhere');
    const dialog = screen.getByRole('dialog', { name: 'Log out everywhere?' });
    expect(dialog).toHaveTextContent('Every session of your account, on every computer and browser, ends now, including this one.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(called).toBe(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });

  it('ends every session: calls the server, then signs out here with its own message', async () => {
    seedSession('finance');
    let called = 0;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/admin/auth/logout-all`, () => {
        called += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/');
    const user = await openAccountMenu('Log out everywhere');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out everywhere' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('You were logged out everywhere. Sign in again.');
    expect(called).toBe(1);
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('stays signed in and shows the server’s reason when it fails', async () => {
    seedSession('finance');
    mockError('post', '/api/v1/admin/auth/logout-all', 500, 'INTERNAL_ERROR', 'Something went wrong');
    renderApp('/');
    const user = await openAccountMenu('Log out everywhere');
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Log out everywhere' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The server had an error.');
    expect(getAuthToken()).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Log out everywhere' })).toBeEnabled(); // it can be tried again
  });
});

describe('Log out', () => {
  it('mocks nothing it should not: a signed-in admin never sees the sign-in page', async () => {
    seedSession('support');
    mockJson('get', '/api/v1/admin/me', 200, { data: { id: 2, fullName: 'Support Admin', username: 'support', role: 'support' } });
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Sign in' })).not.toBeInTheDocument();
  });
});
