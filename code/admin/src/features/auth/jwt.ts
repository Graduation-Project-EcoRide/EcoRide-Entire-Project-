/**
 * The expiry of a token, from its `exp` claim (seconds since 1970). Only the time is read; the signature is the server's business,
 * and the server re-checks every request anyway. Returns null for anything that is not a JWT with a numeric `exp`.
 */
export function tokenExpiry(token: string): Date | null {
  const payload = token.split('.')[1];
  if (payload === undefined) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const claims: unknown = JSON.parse(atob(base64));
    if (typeof claims === 'object' && claims !== null && 'exp' in claims && typeof claims.exp === 'number' && Number.isFinite(claims.exp)) {
      return new Date(claims.exp * 1000);
    }
  } catch {
    // not base64 or not JSON: not a token we can read
  }
  return null;
}
