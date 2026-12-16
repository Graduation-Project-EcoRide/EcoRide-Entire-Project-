import { useAppControl } from "./AppStateContext";
import { useNavigation } from "./NavigationContext";
import { useSessionRole } from "./SessionContext";

/**
 * Back to Login with everything reset: the session (and its stored token), the navigation and the app-level
 * state. The language is kept on purpose. Used by logout, by a session the server refused, and by the screens
 * that end the session themselves (log out everywhere, delete the account).
 */
export function useEndSession(): () => void {
  const { signOut } = useSessionRole();
  const { resetAppState } = useAppControl();
  const { resetNavigation } = useNavigation();
  return () => {
    signOut();
    resetNavigation();
    resetAppState();
  };
}
