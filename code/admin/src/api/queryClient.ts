import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './errors';

/**
 * Server state lives in TanStack Query only (roadmap A-2.5). A refusal from the server (4xx) will not change by asking again, so
 * only a network failure or a 5xx is retried, twice.
 */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: true,
        retry: (failures, error) => failures < 2 && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500),
      },
      mutations: { retry: false },
    },
  });
}
