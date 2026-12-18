import { server } from './server';

/** Counts the requests the app makes from now on, by path (`/api/v1/admin/dashboard/counts`), to prove what a refresh did or did not fetch. */
export function recordRequests() {
  const paths: string[] = [];
  server.events.on('request:start', ({ request }) => {
    paths.push(new URL(request.url).pathname);
  });
  return { count: (path: string): number => paths.filter((p) => p === path).length, all: (): readonly string[] => paths };
}

export const COUNTS_PATH = '/api/v1/admin/dashboard/counts';
