import { render, type RenderResult } from '@testing-library/react';
import { App } from '../App';
import type { AdminRole } from '../app/modules';
import type { Admin } from '../features/auth/AuthContext';
import { TOKEN_STORAGE_KEY } from '../features/auth/tokenStorage';
import { mockJson } from './mockApi';
import { makeToken } from './token';

/** The four seed admins of the backend (code/DataBase/seed.sql), as `GET /admin/me` and the login answer give them. */
export const ADMINS: Record<AdminRole, Admin> = {
  super_admin: { id: 1, fullName: 'Super Admin', username: 'super', role: 'super_admin' },
  support: { id: 2, fullName: 'Support Admin', username: 'support', role: 'support' },
  finance: { id: 3, fullName: 'Finance Admin', username: 'finance', role: 'finance' },
  verification: { id: 4, fullName: 'Verification Admin', username: 'verification', role: 'verification' },
};

/** The counts of an empty dashboard (`GET /admin/dashboard/counts`). */
export const NO_COUNTS = { pendingVerificationItems: 0, pendingTopups: 0, overdueTopups: 0, pendingWithdrawals: 0, openTickets: 0, openDisputes: 0 };

/** Answers the counts with `NO_COUNTS` plus whatever the test says is waiting. */
export function mockCounts(waiting: Partial<typeof NO_COUNTS> = {}): void {
  mockJson('get', '/api/v1/admin/dashboard/counts', 200, { data: { ...NO_COUNTS, ...waiting } });
}

const PAGE = { page: 1, pageSize: 1, hasMore: false };

/** Every queue the home pages read is empty (the "oldest waiting" of each). */
export function mockEmptyQueues(): void {
  mockJson('get', '/api/v1/admin/finance/topups', 200, { data: [] });
  mockJson('get', '/api/v1/admin/finance/withdrawals', 200, { data: [] });
  mockJson('get', '/api/v1/admin/verification/items', 200, { data: [], meta: PAGE });
  mockJson('get', '/api/v1/admin/support/tickets', 200, { data: [], meta: PAGE });
}

/** Opens the app at `path` (the app reads the browser address), with Mantine\u0027s animations off. */
export function renderApp(path = '/'): RenderResult {
  window.history.pushState({}, '', path);
  return render(<App env="test" />);
}

/** Puts a valid token in sessionStorage, as if the admin had signed in and refreshed the page, and lets the server know it. */
export function seedSession(role: AdminRole, token = makeToken({ role })): string {
  sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  mockJson('get', '/api/v1/admin/me', 200, { data: ADMINS[role] });
  mockCounts();
  mockEmptyQueues();
  return token;
}

/** Answers a sign-in with `role` admin and a fresh token; returns the token. */
export function mockLogin(role: AdminRole, token = makeToken({ role })): string {
  mockJson('post', '/api/v1/admin/auth/login', 200, { data: { token, expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString(), admin: ADMINS[role] } });
  mockJson('get', '/api/v1/admin/me', 200, { data: ADMINS[role] });
  mockCounts();
  mockEmptyQueues();
  return token;
}
