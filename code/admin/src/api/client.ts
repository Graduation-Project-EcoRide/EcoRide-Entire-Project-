import createClient from 'openapi-fetch';
import { ApiError } from './errors';
import type { paths } from './generated/schema';

/**
 * The typed API client (roadmap A-2.1). Every path, query and body is checked against the backend's own API description
 * (`npm run api:sync`), so a wrong field is a compile error. The generated paths already start with `/api/v1`, so the base
 * address is the backend's origin only.
 */
const DEFAULT_BASE_URL = 'http://localhost:3000';
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '');

// The admin token lives only in memory here; phase A2 keeps a copy in sessionStorage for a refresh (roadmap A-4.1).
let token: string | null = null;
export const setAuthToken = (next: string | null): void => {
  token = next;
};
export const getAuthToken = (): string | null => token;

// Called when the server answers 401 to a request that carried the token: the session is over (expired, revoked, "log out everywhere").
let onUnauthorized: (() => void) | null = null;
/** Tells the session that the server refused the token (used by the file downloads, which do not go through the typed client). */
export const notifyUnauthorized = (): void => onUnauthorized?.();
export const setUnauthorizedHandler = (handler: (() => void) | null): void => {
  onUnauthorized = handler;
};

/** The envelope of every error: `{ error: { code, message, details } }`. Anything else is not from this API. */
export function toApiError(status: number, body: unknown): ApiError {
  const envelope = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
  if (typeof envelope === 'object' && envelope !== null && 'code' in envelope && typeof envelope.code === 'string') {
    const message = 'message' in envelope && typeof envelope.message === 'string' ? envelope.message : '';
    return new ApiError(status, envelope.code, message, 'details' in envelope ? envelope.details : undefined);
  }
  return new ApiError(status, 'UNEXPECTED_RESPONSE', `HTTP ${status}`);
}

/** A network failure (offline, the server is down, CORS) is one ApiError with the status 0, like any other refusal. */
const guardedFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'The server cannot be reached.');
  }
};

export const client = createClient<paths>({ baseUrl: API_BASE_URL, fetch: guardedFetch });

client.use({
  onRequest({ request }) {
    if (token !== null) request.headers.set('Authorization', `Bearer ${token}`);
    return request;
  },
  onResponse({ request, response }) {
    // A wrong password at sign-in is also a 401, but it carries no token, so it never ends a session.
    if (response.status === 401 && request.headers.has('Authorization')) onUnauthorized?.();
    return response;
  },
});

/**
 * Turns an openapi-fetch result into its data or an ApiError. The backend answers `{ data, meta? }`, so what comes back is that
 * body: a screen reads `.data` and, for a page of a list, `.meta`. A 204 gives `undefined`.
 */
export async function unwrap<T>(pending: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await pending;
  if (!response.ok) throw toApiError(response.status, error);
  return data as T;
}
