import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import type { AdminEvent } from './events';

/**
 * Which queries each event makes stale (roadmap A3, step 2; AD7). An event never carries the data a screen shows: it only says "this
 * changed", and the screen fetches the fresh state. Every event also refreshes the counts, so a badge moves at once instead of waiting for
 * the server's own `admin:counts` (which it sends at most once a second).
 */
export const INVALIDATES: Record<AdminEvent, readonly QueryKey[]> = {
  'admin:verification_item': [queryKeys.verification, queryKeys.counts],
  'admin:topup_submitted': [queryKeys.topups, queryKeys.counts],
  'admin:withdrawal_requested': [queryKeys.withdrawals, queryKeys.counts],
  'admin:ticket': [queryKeys.tickets, queryKeys.counts],
  'admin:flag': [queryKeys.tickets, queryKeys.counts],
  'admin:counts': [queryKeys.counts],
};

export function invalidateFor(queryClient: QueryClient, event: AdminEvent): void {
  for (const queryKey of INVALIDATES[event]) void queryClient.invalidateQueries({ queryKey });
}
