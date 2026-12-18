import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { fetchCounts } from './api';

export type Counts = Awaited<ReturnType<typeof fetchCounts>>;

/** The numbers behind the badges and the home page. Kept true by the realtime events (they invalidate `queryKeys.counts`). */
export function useCounts() {
  return useQuery({ queryKey: queryKeys.counts, queryFn: fetchCounts });
}
