import { useAuth, type Admin } from '../features/auth/AuthContext';

/** Who is signed in: the admin of the session, or null when nobody is (only the sign-in page can be open then). */
export function useCurrentAdmin(): Admin | null {
  const { state } = useAuth();
  return state.status === 'signedIn' ? state.admin : null;
}
