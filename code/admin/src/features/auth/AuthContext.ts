import { createContext, useContext } from 'react';
import type { components } from '../../api/generated/schema';

/** The signed-in admin as `GET /admin/me` gives it: id, full name, username and role. */
export type Admin = components['schemas']['Admin'];

export type AuthState =
  | { status: 'restoring' } // a token was found after a page load and the server is asked who it belongs to
  | { status: 'restoreFailed'; error: unknown } // the server could not be reached; the token is kept and Retry asks again
  | { status: 'signedOut'; notice: string | null } // the sign-in page, with why the session ended (if it did)
  | { status: 'signedIn'; admin: Admin };

export interface Auth {
  state: AuthState;
  signIn: (username: string, password: string) => Promise<void>;
  /** Ends the session on this browser only. */
  signOut: (notice?: string) => void;
  /** Ends every session of this admin, on every device (F39), then this one. */
  logOutEverywhere: () => Promise<void>;
  /** Changes the own password; the server ends the other sessions and answers a new token for this one. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  retryRestore: () => void;
}

export const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside <AuthProvider>.');
  return auth;
}
