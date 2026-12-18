/**
 * The security headers of the production website (roadmap A-4.2, A10). One source: `vite preview` and the end-to-end CSP test use it, and
 * a unit test checks that `deploy/nginx.conf` says the same, so the file served in production cannot drift from what was tested.
 */

/** "https://api.example.org" -> the same origin for the WebSocket: "wss://api.example.org". */
export const socketOrigin = (apiOrigin: string): string => apiOrigin.replace(/^http/, 'ws');

/**
 * The Content Security Policy. Scripts only from the site itself (no inline script, no eval). Styles allow inline because Mantine writes
 * its styles into the page at run time. Connections only to the site, the API and its socket. Files shown from object URLs (`blob:`) may
 * be images and frames (the PDF viewer). Nothing may frame the site or add a `<base>`.
 */
export function contentSecurityPolicy(apiOrigin: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin} ${socketOrigin(apiOrigin)}`,
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The other headers, with the same values nginx sends (HSTS is added by nginx only: it is meaningful over HTTPS). */
export const OTHER_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function securityHeaders(apiOrigin: string): Record<string, string> {
  return { 'Content-Security-Policy': contentSecurityPolicy(apiOrigin), ...OTHER_SECURITY_HEADERS };
}
