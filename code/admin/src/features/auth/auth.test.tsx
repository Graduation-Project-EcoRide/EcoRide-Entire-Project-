import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL, client, getAuthToken, setAuthToken, unwrap } from '../../api/client';
import { t } from '../../i18n/en';
import { modulesFor, type AdminRole } from '../../app/modules';
import { ADMINS, mockLogin, renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { mockError, mockJson, mockNetworkError } from '../../test/mockApi';
import { server } from '../../test/server';
import { makeToken } from '../../test/token';
import { TOKEN_STORAGE_KEY } from './tokenStorage';

const ROLES: AdminRole[] = ['super_admin', 'support', 'finance', 'verification'];
const menu = () => within(screen.getByRole('navigation', { name: 'Main menu' }));
// the label of each link (a badge with a number may sit beside it)
const menuLabels = () => menu().getAllByRole('link').map((link) => link.querySelector('.mantine-NavLink-label')?.textContent);

async function signIn(username: string, password: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Username'), username);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return user;
}

describe('signing in', () => {
  it('sends a signed-out visitor to the sign-in page', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sign-in');
  });

  it.each(ROLES)('signs in a %s admin: Home, the name and role, and only that role’s menu', async (role) => {
    mockLogin(role);
    renderApp('/');
    await signIn(ADMINS[role].username, 'Test@1234');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(menuLabels()).toEqual(['Home', ...modulesFor(role).map((m) => m.label)]);
    const account = screen.getByRole('button', { name: /Account menu/ });
    expect(account).toHaveTextContent(ADMINS[role].fullName);
    expect(account).toHaveTextContent(t.roles[role]);
  });

  it('sends the typed username and password to the server', async () => {
    const bodies: unknown[] = [];
    mockLogin('support');
    server.use(
      http.post(`${API_BASE_URL}/api/v1/admin/auth/login`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: { token: makeToken(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), admin: ADMINS.support } });
      }),
    );
    renderApp('/');
    await signIn('support', 'Test@1234');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    expect(bodies).toEqual([{ username: 'support', password: 'Test@1234' }]);
  });

  it('keeps the token in memory and sessionStorage only, never in localStorage, a cookie or the address', async () => {
    const token = mockLogin('finance');
    renderApp('/');
    await signIn('finance', 'Test@1234');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    expect(getAuthToken()).toBe(token);
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe(token);
    const everythingInLocalStorage = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i) ?? '') ?? '').join();
    expect(everythingInLocalStorage).not.toContain(token);
    expect(document.cookie).not.toContain(token);
    expect(window.location.href).not.toContain(token);
  });

  it('goes back to the page the admin was trying to open', async () => {
    mockLogin('finance');
    renderApp('/finance/topups');
    await signIn('finance', 'Test@1234');
    expect(await screen.findByRole('heading', { level: 1, name: 'Top-ups' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/finance/topups');
  });

  it('never redirects to an address outside the dashboard', async () => {
    mockLogin('support');
    window.history.pushState({ from: '//evil.example' }, '', '/sign-in');
    renderApp('/sign-in');
    await signIn('support', 'Test@1234');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('leaves the sign-in page for a signed-in admin', async () => {
    seedSession('support');
    renderApp('/sign-in');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });
});

describe('the refusals at sign-in', () => {
  const attempt = async () => {
    renderApp('/');
    await signIn('someone', 'Whatever1');
    return screen.findByRole('alert');
  };

  it('says "the username or the password is wrong", never which one (roadmap A-4.4)', async () => {
    mockError('post', '/api/v1/admin/auth/login', 401, 'INVALID_CREDENTIALS', 'Wrong username or password');
    expect(await attempt()).toHaveTextContent('The username or the password is wrong.');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText(/session ended/i)).not.toBeInTheDocument(); // a 401 at sign-in is not an expired session
  });

  it('tells a deactivated admin so', async () => {
    mockError('post', '/api/v1/admin/auth/login', 403, 'ACCOUNT_DEACTIVATED');
    expect(await attempt()).toHaveTextContent('This admin account is deactivated. Ask a Super Admin.');
  });

  it('shows the rate limit as the server states it', async () => {
    mockError('post', '/api/v1/admin/auth/login', 429, 'RATE_LIMITED');
    expect(await attempt()).toHaveTextContent('Too many requests. Wait a few minutes and try again.');
  });

  it('explains an unreachable server', async () => {
    mockNetworkError('post', '/api/v1/admin/auth/login');
    expect(await attempt()).toHaveTextContent('The server cannot be reached.');
  });

  it('asks for both fields before it calls the server', async () => {
    renderApp('/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your username.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
  });

  it('lets the admin try again after a refusal', async () => {
    mockError('post', '/api/v1/admin/auth/login', 401, 'INVALID_CREDENTIALS');
    renderApp('/');
    const user = await signIn('support', 'Wrong1234');
    await screen.findByRole('alert');
    mockLogin('support');
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'Test@1234');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });
});

describe('the session after a page refresh', () => {
  it('is restored from sessionStorage: the server is asked who it is, with the token', async () => {
    const token = makeToken({ role: 'verification' });
    const seen: (string | null)[] = [];
    seedSession('verification', token);
    server.use(
      http.get(`${API_BASE_URL}/api/v1/admin/me`, ({ request }) => {
        seen.push(request.headers.get('Authorization'));
        return HttpResponse.json({ data: ADMINS.verification });
      }),
    );
    renderApp('/verification');
    expect(await screen.findByRole('heading', { level: 1, name: 'Driver verification' })).toBeInTheDocument();
    expect(seen).toEqual([`Bearer ${token}`]);
    expect(menuLabels()).toEqual(['Home', 'Driver verification', 'Reports']);
  });

  it('is refused by the server (a revoked token): the sign-in page says the session ended', async () => {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, makeToken());
    mockError('get', '/api/v1/admin/me', 401, 'UNAUTHENTICATED');
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('is already expired: the server is not even asked', async () => {
    let asked = 0;
    sessionStorage.setItem(TOKEN_STORAGE_KEY, makeToken({ expiresInSec: -60 }));
    server.use(
      http.get(`${API_BASE_URL}/api/v1/admin/me`, () => {
        asked += 1;
        return HttpResponse.json({ data: ADMINS.support });
      }),
    );
    renderApp('/');
    expect(await screen.findByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
    expect(asked).toBe(0);
  });

  it('cannot reach the server: keeps the token, says so, and Retry opens the session', async () => {
    const token = makeToken();
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    mockNetworkError('get', '/api/v1/admin/me');
    renderApp('/');
    expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBe(token);
    mockJson('get', '/api/v1/admin/me', 200, { data: ADMINS.support });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });
});

describe('the end of a session', () => {
  it('ends by itself when the token expires (from its exp), with the message', async () => {
    seedSession('support', makeToken({ role: 'support', expiresInSec: 2 }));
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('ends when the server answers 401 to any request, and forgets the previous admin’s data', async () => {
    seedSession('finance');
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    mockError('get', '/api/v1/admin/me', 401, 'UNAUTHENTICATED');
    await unwrap(client.GET('/api/v1/admin/me')).catch(() => undefined);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('"Log out" ends this session, with its own message', async () => {
    seedSession('support');
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    await user.click(screen.getByRole('button', { name: /Account menu/ }));
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('You are logged out.');
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });
});

describe('the pages of each role', () => {
  const OTHER_ROLE_PAGES: [AdminRole, string][] = [
    ['support', '/finance/topups'],
    ['finance', '/support/tickets'],
    ['verification', '/super/settings'],
    ['super_admin', '/verification'],
    ['super_admin', '/support/users'],
    ['finance', '/verification'],
  ];
  it.each(OTHER_ROLE_PAGES)('shows %s "No access" on %s, and the menu is unchanged', async (role, path) => {
    seedSession(role);
    renderApp(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(window.location.pathname).toBe(path);
    expect(menuLabels()).toEqual(['Home', ...modulesFor(role).map((m) => m.label)]);
  });

  it.each(ROLES)('opens every page of its own menu: %s', async (role) => {
    seedSession(role);
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    for (const module of modulesFor(role)) {
      await userEvent.setup().click(menu().getByRole('link', { name: module.label }));
      expect(await screen.findByRole('heading', { level: 1, name: module.label }, { timeout: 8000 })).toBeInTheDocument(); // a page's code is loaded when it is first opened
    }
  });

  it('shows "Page not found" inside the layout for an unknown address', async () => {
    seedSession('support');
    renderApp('/nothing/here');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it('the sign-in page has no axe violations, with and without an error', async () => {
    const { container } = renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await expectNoAxeViolations(container);
    mockError('post', '/api/v1/admin/auth/login', 401, 'INVALID_CREDENTIALS');
    await signIn('x', 'y');
    await screen.findByRole('alert');
    await expectNoAxeViolations(container);
  });

  it('every page has exactly one h1', async () => {
    seedSession('super_admin');
    for (const path of ['/', '/reports', '/no-access', '/missing', '/verification']) {
      const { unmount } = renderApp(path);
      await screen.findAllByRole('heading', { level: 1 });
      expect(screen.getAllByRole('heading', { level: 1 }), path).toHaveLength(1);
      unmount();
    }
  });

  it('the signed-in layout has no axe violations', async () => {
    seedSession('super_admin');
    const { container } = renderApp('/super/settings');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await expectNoAxeViolations(container);
  });
});

// Keep the module-level token clean between tests of other files in the same worker.
describe('cleanup', () => {
  it('leaves no token behind', () => {
    setAuthToken(null);
    expect(getAuthToken()).toBeNull();
  });
});
