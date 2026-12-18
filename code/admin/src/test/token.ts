const base64url = (value: unknown): string => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A token shaped like the backend's (header.payload.signature, with `exp` in seconds). The signature is fake: only the server checks it. */
export function makeToken({ role = 'support', expiresInSec = 8 * 3600 }: { role?: string; expiresInSec?: number } = {}): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: 1, typ: 'admin', role, tv: 0, exp })}.fake-signature`;
}
