/**
 * The one HTTP client for the EcoRide backend (code/backend, REST under /api/v1).
 *
 * Paths and bodies are typed from the backend's OpenAPI file (`generated/schema.d.ts`, `npm run api:sync`),
 * so a request or an answer of the wrong shape fails `npm run typecheck`. Answers are `{ data, meta? }`;
 * errors are `{ error: { code, message, details } }` and are thrown as `ApiError`.
 */
import type { components, paths } from "./generated/schema";

type Method = "get" | "post" | "put" | "patch" | "delete";
type FullPath = keyof paths;
/** A backend path without the /api/v1 prefix, for example "/auth/login" or "/bookings/{id}". */
type ApiPath = FullPath extends infer K ? (K extends `/api/v1${infer Rest}` ? Rest : never) : never;
type Operation<P extends ApiPath, M extends Method> = NonNullable<paths[`/api/v1${P}` & FullPath][M]>;

type JsonBody<Op> = Op extends { requestBody?: { content: { "application/json": infer Body } } } ? Body : never;
type SuccessStatus = 200 | 201 | 202 | 204;
type SuccessJson<Op> = Op extends { responses: infer R }
  ? { [S in keyof R & SuccessStatus]: R[S] extends { content: { "application/json": infer J } } ? J : undefined }[keyof R & SuccessStatus]
  : never;

export type ErrorCode = components["schemas"]["ErrorCode"] | "NETWORK_ERROR";

/** A refused request (the backend's stable error code) or a request that never got an answer (`NETWORK_ERROR`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly details: unknown,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

const TIMEOUT_MS = 15000;
// An upload (a photo, a proof, a document: up to 5 MB) can take much longer than a JSON request on a mobile network.
const UPLOAD_TIMEOUT_MS = 60000;

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
// While the session's token is being replaced (a password or phone change), the server revokes the old token and
// closes this device's socket before it answers with the new one. Refusals of the old token are expected then.
let rotating = 0;

/** The session's token, sent as `Authorization: Bearer` (set by SessionProvider). */
export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Called when a request that carried the token answers 401: the session ended (revoked or expired). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/**
 * Runs a change that replaces the session's token (a password or phone change): `change` should call the API and
 * store the new token. Until it settles, a refusal of the old token does not end the session.
 */
export async function withTokenRotation<T>(change: () => Promise<T>): Promise<T> {
  rotating += 1;
  try {
    return await change();
  } finally {
    rotating -= 1;
  }
}

/** The `Authorization` header for loading a private file (a photo) with an image component. */
export function authorizationHeader(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

/** The server's origin, read at every use: Expo inlines it in the app, and the live tests set it in Node. */
export function serverOrigin(): string {
  return (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "");
}

/**
 * The server refused `refusedToken` (a 401, or the socket connection): end the session, unless that token is no
 * longer the session's (it was just replaced) or a replacement is under way.
 */
export function reportUnauthorized(refusedToken: string) {
  if (rotating > 0 || refusedToken !== authToken) return;
  onUnauthorized?.();
}

type Options<Op> = {
  body?: JsonBody<Op>;
  /** `{id}`-style path parameters. */
  params?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | undefined>;
  /** A multipart form (uploads). Takes the place of `body`. */
  form?: FormData;
  /** Use this token instead of the session's (session restore checks a stored token before signing in). */
  token?: string | null;
  /** A 401 does not end the session (logout: the session is ending anyway). */
  ignoreUnauthorized?: boolean;
};

export async function apiRequest<M extends Method, P extends ApiPath>(
  method: M,
  path: P,
  options: Options<Operation<P, M>> = {},
): Promise<SuccessJson<Operation<P, M>>> {
  let url = serverOrigin() + "/api/v1" + path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(options.params?.[name] ?? "")));
  const query = Object.entries(options.query ?? {}).filter(([, v]) => v !== undefined);
  if (query.length) url += "?" + query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");

  const token = options.token !== undefined ? options.token : authToken;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: string | FormData | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.form ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { method: method.toUpperCase(), headers, body: body ?? null, signal: controller.signal });
  } catch (cause) {
    // `details.reason` says why the request never got an answer (for developers; the screens show a translated text).
    throw new ApiError(0, "NETWORK_ERROR", { reason: String(cause) });
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  const json: unknown = text ? safeParse(text) : undefined;
  if (response.ok) return json as SuccessJson<Operation<P, M>>;

  const error = (json as { error?: { code?: ErrorCode; details?: unknown } } | undefined)?.error;
  if (response.status === 401 && token && !options.ignoreUnauthorized) reportUnauthorized(token);
  throw new ApiError(response.status, error?.code ?? "INTERNAL_ERROR", error?.details ?? null);
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
