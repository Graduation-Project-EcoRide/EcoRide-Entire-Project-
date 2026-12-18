import type { ReactElement } from 'react';
import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { RequireAuth } from '../features/auth/RequireAuth';
import { RequireModule } from '../features/auth/RequireModule';
import { SignInPage } from '../features/auth/SignInPage';
import { HomePage } from '../features/dashboard/HomePage';
import { TopupsPage } from '../features/finance/TopupsPage';
import { TransactionsPage } from '../features/finance/TransactionsPage';
import { WithdrawalsPage } from '../features/finance/WithdrawalsPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { AdminsPage } from '../features/super/AdminsPage';
import { AuditLogPage } from '../features/super/AuditLogPage';
import { BroadcastsPage } from '../features/super/BroadcastsPage';
import { SettingsPage } from '../features/super/SettingsPage';
import { RideDetailPage } from '../features/support/RideDetailPage';
import { TicketDetailPage } from '../features/support/TicketDetailPage';
import { TicketsPage } from '../features/support/TicketsPage';
import { UserDetailPage } from '../features/support/UserDetailPage';
import { UsersPage } from '../features/support/UsersPage';
import { VerificationItemPage } from '../features/verification/VerificationItemPage';
import { VerificationPage } from '../features/verification/VerificationPage';
import { NoAccessPage } from '../pages/NoAccessPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { MODULES, type ModuleId } from './modules';
import { ShellRoute } from './Shell';

/**
 * Every page of the dashboard. The sign-in page is open to everyone; every other page is behind RequireAuth, and each module's page
 * behind RequireModule (its role list is in modules.ts). A module page stays a placeholder until its phase of the roadmap builds it.
 */
/** The modules whose phase is built: their page replaces the placeholder. */
const PAGES: Partial<Record<ModuleId, ReactElement>> = {
  verification: <VerificationPage />,
  topups: <TopupsPage />,
  withdrawals: <WithdrawalsPage />,
  transactions: <TransactionsPage />,
  tickets: <TicketsPage />,
  users: <UsersPage />,
  admins: <AdminsPage />,
  settings: <SettingsPage />,
  broadcasts: <BroadcastsPage />,
  auditLog: <AuditLogPage />,
  reports: <ReportsPage />,
};

export const routes: RouteObject[] = [
  { path: 'sign-in', element: <SignInPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <ShellRoute />,
        children: [
          { index: true, element: <HomePage /> },
          ...MODULES.map(
            (module): RouteObject => ({
              path: module.path.slice(1),
              element: (
                <RequireModule id={module.id}>
                  {PAGES[module.id] ?? <PlaceholderPage title={module.label} phase={module.phase} />}
                </RequireModule>
              ),
            }),
          ),
          {
            path: 'verification/:driverId',
            element: (
              <RequireModule id="verification">
                <VerificationItemPage />
              </RequireModule>
            ),
          },
          {
            path: 'support/tickets/:id',
            element: (
              <RequireModule id="tickets">
                <TicketDetailPage />
              </RequireModule>
            ),
          },
          {
            path: 'support/users/:id',
            element: (
              <RequireModule id="users">
                <UserDetailPage />
              </RequireModule>
            ),
          },
          {
            path: 'support/rides/:id',
            element: (
              <RequireModule id="tickets">
                <RideDetailPage />
              </RequireModule>
            ),
          },
          { path: 'no-access', element: <NoAccessPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const makeRouter = () => createBrowserRouter(routes);
export const makeTestRouter = (initialEntries: string[]) => createMemoryRouter(routes, { initialEntries });
