import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';

/** After a Support decision: tickets, users, rides, the ledger and the counts may all have changed. */
export function useRefreshSupport() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([queryKeys.tickets, queryKeys.users, queryKeys.rides, queryKeys.transactions, queryKeys.counts].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };
}
