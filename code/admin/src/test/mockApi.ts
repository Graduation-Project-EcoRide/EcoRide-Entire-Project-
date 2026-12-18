import { http, HttpResponse } from 'msw';
import { API_BASE_URL } from '../api/client';
import type { paths } from '../api/generated/schema';
import { server } from './server';

type Method = 'get' | 'post' | 'put' | 'delete' | 'patch';

/** The JSON body the API description gives for `method path` answering `status`: a wrong field in a mock is a compile error. */
type JsonBody<P extends keyof paths, M extends Method, S extends number> = paths[P] extends Record<M, { responses: infer R }>
  ? S extends keyof R
    ? R[S] extends { content: { 'application/json': infer B } }
      ? B
      : never
    : never
  : never;

/** `/api/v1/admin/users/{id}` -> the MSW pattern `/api/v1/admin/users/:id`. */
const pattern = (path: string): string => `${API_BASE_URL}${path.replace(/\{(\w+)\}/g, ':$1')}`;

/**
 * Answers `method path` with `status` and `body` for the rest of the test. The body is typed from the backend's API description,
 * so the mock cannot drift from the real API unnoticed.
 */
export function mockJson<P extends keyof paths, M extends Method, S extends number>(method: M, path: P, status: S, body: JsonBody<P, M, S>): void {
  server.use(http[method](pattern(path), () => HttpResponse.json(body as Record<string, unknown>, { status })));
}

/** Answers with the backend's error envelope. */
export function mockError(method: Method, path: keyof paths, status: number, code: string, message = code, details?: unknown): void {
  server.use(http[method](pattern(path), () => HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status })));
}

/** Makes the call fail as when the server cannot be reached. */
export function mockNetworkError(method: Method, path: keyof paths): void {
  server.use(http[method](pattern(path), () => HttpResponse.error()));
}
