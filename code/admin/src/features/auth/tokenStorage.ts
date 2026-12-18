/**
 * The admin token between page loads (roadmap A-4.1): `sessionStorage`, so a refresh keeps the session and closing the tab ends it.
 * Never `localStorage`, never a cookie, never the address. Storage may be blocked by the browser; then the session simply lives in
 * memory and a refresh signs out.
 */
const KEY = 'ecoride.admin.token';

export function saveToken(token: string): void {
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // storage blocked: memory only
  }
}

export function loadToken(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearToken(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

export const TOKEN_STORAGE_KEY = KEY;
