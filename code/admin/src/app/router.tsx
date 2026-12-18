import { lazy, Suspense, type ComponentType, type LazyExoticComponent, type ReactElement } from 'react';
import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { LoadingState } from '../components/PageState';
import { RequireAuth } from '../features/auth/RequireAuth';
import { RequireModule } from '../features/auth/RequireModule';
import { SignInPage } from '../features/auth/SignInPage';
import { HomePage } from '../features/dashboard/HomePage';
import { NoAccessPage } from '../pages/NoAccessPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { MODULES, type ModuleId } from './modules';
import { ShellRoute } from './Shell';

/**
 * Every page of a module is loaded when it is first opened (roadmap A10): a role downloads only the code of the pages it uses, and the
 * charts library comes only with the reports. `page` makes a lazy page out of a named export.
 */
function page<Name extends string>(load: () => Promise<Record<Name, ComponentType>>, name: Name): LazyExoticComponent<ComponentType> {
  return lazy(async () => ({ default: (await load())[name] }));
}

const VerificationPage = page(() => import('../features/verification/VerificationPage'), 'VerificationPage');
const VerificationItemPage = page(() => import('../features/verification/VerificationItemPage'), 'VerificationItemPage');
const TopupsPage = page(() => import('../features/finance/TopupsPage'), 'TopupsPage');
const WithdrawalsPage = page(() => import('../features/finance/WithdrawalsPage'), 'WithdrawalsPage');
const TransactionsPage = page(() => import('../features/finance/TransactionsPage'), 'TransactionsPage');
const TicketsPage = page(() => import('../features/support/TicketsPage'), 'TicketsPage');
const TicketDetailPage = page(() => import('../features/support/TicketDetailPage'), 'TicketDetailPage');
const UsersPage = page(() => import('../features/support/UsersPage'), 'UsersPage');
const UserDetailPage = page(() => import('../features/support/UserDetailPage'), 'UserDetailPage');
const RideDetailPage = page(() => import('../features/support/RideDetailPage'), 'RideDetailPage');
const AdminsPage = page(() => import('../features/super/AdminsPage'), 'AdminsPage');
const SettingsPage = page(() => import('../features/super/SettingsPage'), 'SettingsPage');
const BroadcastsPage = page(() => import('../features/super/BroadcastsPage'), 'BroadcastsPage');
const AuditLogPage = page(() => import('../features/super/AuditLogPage'), 'AuditLogPage');
const ReportsPage = page(() => import('../features/reports/ReportsPage'), 'ReportsPage');

/** The page of every module (the menu entries are in modules.ts). The record type makes a module without a page a compile error. */
const PAGES: Record<ModuleId, LazyExoticComponent<ComponentType>> = {
  verification: VerificationPage,
  topups: TopupsPage,
  withdrawals: WithdrawalsPage,
  transactions: TransactionsPage,
  tickets: TicketsPage,
  users: UsersPage,
  admins: AdminsPage,
  settings: SettingsPage,
  broadcasts: BroadcastsPage,
  auditLog: AuditLogPage,
  reports: ReportsPage,
};

/** A page of a module for the roles of that module, with the loading state while its code arrives. */
function guarded(id: ModuleId, Page: LazyExoticComponent<ComponentType>): ReactElement {
  return (
    <RequireModule id={id}>
      <Suspense fallback={<LoadingState />}>
        <Page />
      </Suspense>
    </RequireModule>
  );
}

/**
 * Every page of the dashboard. The sign-in page is open to everyone; every other page is behind RequireAuth, and each module's page
 * behind RequireModule (its role list is in modules.ts).
 */
export const routes: RouteObject[] = [
  { path: 'sign-in', element: <SignInPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <ShellRoute />,
        children: [
          { index: true, element: <HomePage /> },
          ...MODULES.map((module): RouteObject => ({ path: module.path.slice(1), element: guarded(module.id, PAGES[module.id]) })),
          { path: 'verification/:driverId', element: guarded('verification', VerificationItemPage) },
          { path: 'support/tickets/:id', element: guarded('tickets', TicketDetailPage) },
          { path: 'support/users/:id', element: guarded('users', UserDetailPage) },
          { path: 'support/rides/:id', element: guarded('tickets', RideDetailPage) },
          { path: 'no-access', element: <NoAccessPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const makeRouter = () => createBrowserRouter(routes);
export const makeTestRouter = (initialEntries: string[]) => createMemoryRouter(routes, { initialEntries });
