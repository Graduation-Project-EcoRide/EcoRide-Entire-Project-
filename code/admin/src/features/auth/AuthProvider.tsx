import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { setAuthToken, setUnauthorizedHandler } from '../../api/client';
import { ApiError } from '../../api/errors';
import { t } from '../../i18n/en';
import { changeOwnPassword, fetchMe, login, logoutEverywhere } from './api';
import { AuthContext, type Admin, type Auth, type AuthState } from './AuthContext';
import { tokenExpiry } from './jwt';
import { clearToken, loadToken, saveToken } from './tokenStorage';

const MAX_TIMER_MS = 2 ** 31 - 1; // the longest setTimeout can wait

/**
 * What is known at the very first render, from sessionStorage alone: no token means the sign-in page; a token that is already past
 * its expiry is thrown away with the "session ended" message; any other token must still be checked with the server.
 */
function initialState(): AuthState {
  const stored = loadToken();
  if (stored === null) return { status: 'signedOut', notice: null };
  const expiry = tokenExpiry(stored);
  if (expiry !== null && expiry.getTime() <= Date.now()) {
    clearToken();
    return { status: 'signedOut', notice: t.auth.sessionEnded };
  }
  return { status: 'restoring' };
}

/**
 * The admin session (roadmap A2, A-4.1). The token is kept in memory (`api/client`) and in sessionStorage; this component restores
 * it after a page load, ends the session when the token expires (from its `exp`), when the server answers 401, or when the admin
 * logs out, and empties the query cache every time so the next admin never sees the previous one's data.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(initialState);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 'open' only while an admin is signed in: a late 401 after "log out" must not replace its message with "session ended"
  const phase = useRef<'restoring' | 'open' | 'closed'>(state.status === 'restoring' ? 'restoring' : 'closed');

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const endSession = useCallback(
    (notice: string | null) => {
      stopTimer();
      phase.current = 'closed';
      setAuthToken(null);
      clearToken();
      queryClient.clear();
      setState({ status: 'signedOut', notice });
    },
    [queryClient, stopTimer],
  );

  // Ends the session at the token's own expiry time. A token we cannot read is left to the server's 401, and so is one that expires
  // later than a timer can wait (about 24 days; an admin token lasts 8 hours, F20).
  const scheduleExpiry = useCallback(
    (token: string) => {
      stopTimer();
      const expiry = tokenExpiry(token);
      if (expiry === null) return;
      const wait = expiry.getTime() - Date.now();
      if (wait > MAX_TIMER_MS) return;
      if (wait <= 0) {
        endSession(t.auth.sessionEnded);
        return;
      }
      timer.current = setTimeout(() => {
        endSession(t.auth.sessionEnded);
      }, wait);
    },
    [endSession, stopTimer],
  );

  const beginSession = useCallback(
    (token: string, admin: Admin) => {
      setAuthToken(token);
      saveToken(token);
      phase.current = 'open';
      scheduleExpiry(token);
      setState({ status: 'signedIn', admin });
    },
    [scheduleExpiry],
  );

  // The stored token is checked with the server before anything is shown. Every state change here comes after the await.
  const verify = useCallback(
    async (token: string, isCancelled: () => boolean) => {
      setAuthToken(token);
      try {
        const me = await fetchMe();
        if (!isCancelled()) beginSession(token, me.data);
      } catch (error) {
        if (isCancelled()) return;
        if (error instanceof ApiError && error.status !== 0 && error.status < 500) endSession(t.auth.sessionEnded);
        else {
          setAuthToken(null); // kept in storage: Retry asks again
          setState({ status: 'restoreFailed', error });
        }
      }
    },
    [beginSession, endSession],
  );

  // After a page load with a token that is still valid.
  useEffect(() => {
    const token = loadToken();
    if (token === null || phase.current !== 'restoring') return;
    let cancelled = false;
    void verify(token, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [verify]);

  // Any 401 while signed in (a token revoked by "log out everywhere" on another computer, for example) ends the session.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (phase.current === 'open') endSession(t.auth.sessionEnded);
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [endSession]);

  useEffect(() => stopTimer, [stopTimer]);

  const auth = useMemo<Auth>(
    () => ({
      state,
      signIn: async (username, password) => {
        const body = await login(username, password);
        beginSession(body.data.token, body.data.admin);
      },
      signOut: (notice) => {
        endSession(notice ?? t.auth.loggedOut);
      },
      logOutEverywhere: async () => {
        await logoutEverywhere();
        endSession(t.auth.loggedOutEverywhere);
      },
      changePassword: async (currentPassword, newPassword) => {
        const body = await changeOwnPassword(currentPassword, newPassword);
        // the old token is dead now; the new one keeps this session going
        setAuthToken(body.data.token);
        saveToken(body.data.token);
        scheduleExpiry(body.data.token);
      },
      retryRestore: () => {
        const token = loadToken();
        if (token === null) {
          endSession(null);
          return;
        }
        phase.current = 'restoring';
        setState({ status: 'restoring' });
        void verify(token, () => false);
      },
    }),
    [state, beginSession, endSession, scheduleExpiry, verify],
  );

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}
