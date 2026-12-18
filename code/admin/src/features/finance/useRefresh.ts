import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';

/** After a money decision: the queues, the ledger and the counts are all stale (a mutation invalidates exactly what it changes, roadmap A-2.5). */
export function useRefreshFinance() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([queryKeys.topups, queryKeys.withdrawals, queryKeys.transactions, queryKeys.counts].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}
