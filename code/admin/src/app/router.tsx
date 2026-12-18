import { createBrowserRouter, createMemoryRouter, type RouteObject } from 'react-router-dom';
import { RequireAuth } from '../features/auth/RequireAuth';
import { RequireModule } from '../features/auth/RequireModule';
import { SignInPage } from '../features/auth/SignInPage';
import { HomePage } from '../features/dashboard/HomePage';
import { NoAccessPage } from '../pages/NoAccessPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { MODULES } from './modules';
import { ShellRoute } from './Shell';

/**
 * Every page of the dashboard. The sign-in page is open to everyone; every other page is behind RequireAuth, and each module's page
 * behind RequireModule (its role list is in modules.ts). A module page stays a placeholder until its phase of the roadmap builds it.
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
          ...MODULES.map(
            (module): RouteObject => ({
              path: module.path.slice(1),
              element: (
                <RequireModule id={module.id}>
                  <PlaceholderPage title={module.label} phase={module.phase} />
                </RequireModule>
              ),
            }),
          ),
          { path: 'no-access', element: <NoAccessPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export const makeRouter = () => createBrowserRouter(routes);
export const makeTestRouter = (initialEntries: string[]) => createMemoryRouter(routes, { initialEntries });
