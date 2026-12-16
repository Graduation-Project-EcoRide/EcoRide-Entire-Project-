import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { getMe, type AuthSession, type User } from "../api/auth";
import { ApiError, setAuthToken } from "../api/client";
import { clearToken, loadToken, saveToken } from "../api/tokenStore";
import { ACCENTS } from "../theme";

/** Starting values of the session; logout goes back to exactly these. */
const INITIAL_SESSION = {
  isDriver: false,
  userName: "",
  phone: "",
};

/**
 * The signed-in user and the fields several screens read: the role, the display name and the phone number.
 * `me` is the backend's user (`GET /me` or the login answer); the token lives in secure storage and in the
 * API client. Before sign-in, `phone` is the number typed on the auth screens.
 */
type Session = {
  me: User | null;
  /** The login token while signed in (the socket connection uses it); null before sign-in. */
  token: string | null;
  isDriver: boolean;
  setIsDriver: React.Dispatch<React.SetStateAction<boolean>>;
  userName: string;
  setUserName: React.Dispatch<React.SetStateAction<string>>;
  phone: string;
  setPhone: React.Dispatch<React.SetStateAction<string>>;
  /** Bumped when the user's photo is set or removed, so the picture is loaded again (the photo's URL does not change). */
  photoVersion: number;
  bumpPhotoVersion: () => void;
  /** Replace the user's data after the backend answered with it (a name change, a mode switch). Keeps the token and the role shown. */
  setUser: (user: User) => void;
  /** Reload the signed-in user from the server (after the driver status changed, or an application was sent). */
  refreshMe: () => Promise<void>;
  /** The backend gave a new token for this session (a password change): keep using it. */
  replaceToken: (token: string) => Promise<void>;
  /** Start a session from a login or registration answer: keeps the token and opens the user's last mode. */
  signIn: (session: AuthSession) => Promise<void>;
  /** End the session on this device (the token is forgotten) and go back to the starting values. */
  signOut: () => void;
  /**
   * At startup: the stored token's user, or null when there is none. A token the backend refuses is forgotten
   * and the ApiError is thrown; so is a network error (the token is kept for the next start).
   */
  restoreSession: () => Promise<User | null>;
};

const SessionContext = createContext<Session | null>(null);

/**
 * The part of the session that almost never changes: the role, sign-out, restore and the reset. The shell and
 * navigation read only this, so typing a name or a phone number does not re-render them (docs/REFACTORING_HISTORY.md).
 */
type SessionRole = Pick<Session, "isDriver" | "setIsDriver" | "signOut" | "restoreSession">;
const SessionRoleContext = createContext<SessionRole | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [isDriver, setIsDriver] = useState(INITIAL_SESSION.isDriver);
  const [userName, setUserName] = useState(INITIAL_SESSION.userName);
  const [phone, setPhone] = useState(INITIAL_SESSION.phone);

  const resetSession = useCallback(() => {
    setMe(null);
    setToken(null);
    setIsDriver(INITIAL_SESSION.isDriver);
    setUserName(INITIAL_SESSION.userName);
    setPhone(INITIAL_SESSION.phone);
  }, []);

  const apply = useCallback((newToken: string, user: User) => {
    setAuthToken(newToken);
    setToken(newToken);
    setMe(user);
    setUserName(user.fullName);
    setPhone(user.phone);
    setIsDriver(user.lastMode === "driver");
  }, []);

  const signIn = useCallback(
    async ({ token, user }: AuthSession) => {
      apply(token, user);
      // Without storage the session still works until the app closes.
      await saveToken(token).catch(() => undefined);
    },
    [apply],
  );

  const bumpPhotoVersion = useCallback(() => setPhotoVersion((version) => version + 1), []);

  const setUser = useCallback((user: User) => {
    setMe(user);
    setUserName(user.fullName);
    setPhone(user.phone);
  }, []);

  const refreshMe = useCallback(async () => setUser(await getMe()), [setUser]);

  const replaceToken = useCallback(async (newToken: string) => {
    setAuthToken(newToken);
    setToken(newToken);
    await saveToken(newToken).catch(() => undefined);
  }, []);

  const signOut = useCallback(() => {
    setAuthToken(null);
    void clearToken().catch(() => undefined);
    resetSession();
  }, [resetSession]);

  const restoreSession = useCallback(async () => {
    const token = await loadToken().catch(() => null);
    if (!token) return null;
    try {
      const user = await getMe(token);
      apply(token, user);
      return user;
    } catch (error) {
      if (error instanceof ApiError && error.code !== "NETWORK_ERROR") await clearToken().catch(() => undefined);
      throw error;
    }
  }, [apply]);

  const value = useMemo(
    () => ({ me, token, isDriver, setIsDriver, userName, setUserName, phone, setPhone, photoVersion, bumpPhotoVersion, setUser, refreshMe, replaceToken, signIn, signOut, restoreSession }),
    [me, token, isDriver, userName, phone, photoVersion, bumpPhotoVersion, setUser, refreshMe, replaceToken, signIn, signOut, restoreSession],
  );
  // The setters and callbacks never change identity: only the role itself does.
  const role = useMemo<SessionRole>(
    () => ({ isDriver, setIsDriver, signOut, restoreSession }),
    [isDriver, signOut, restoreSession],
  );
  return (
    <SessionRoleContext.Provider value={role}>
      <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
    </SessionRoleContext.Provider>
  );
}

/**
 * The colours of the current role (theme.ts ACCENTS): green for the passenger (and before sign-in), teal for the driver.
 * Works outside the provider too (green), so a base component never fails for lack of a session.
 */
export function useAccent() {
  return ACCENTS[useContext(SessionRoleContext)?.isDriver ? "teal" : "green"];
}

/** For the shell and navigation: re-renders only when the role changes. Screens use useSession(). */
export function useSessionRole(): SessionRole {
  const value = useContext(SessionRoleContext);
  if (!value) throw new Error("useSessionRole must be used inside <SessionProvider>");
  return value;
}

export function useSession(): Session {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
