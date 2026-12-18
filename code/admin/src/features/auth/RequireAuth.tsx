import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { useAuth } from './AuthContext';

/**
 * Every page except the sign-in page. While the stored token is checked it shows a loading state, if the server cannot be reached it
 * says so with Retry, and without a session it sends the admin to the sign-in page, remembering where they were going.
 */
export function RequireAuth() {
  const { state, retryRestore } = useAuth();
  const location = useLocation();
  switch (state.status) {
    case 'restoring':
      return <LoadingState label={t.auth.restoring} />;
    case 'restoreFailed':
      return <ErrorState error={state.error} onRetry={retryRestore} />;
    case 'signedOut':
      return <Navigate to="/sign-in" replace state={{ from: `${location.pathname}${location.search}` }} />;
    case 'signedIn':
      return <Outlet />;
  }
}
