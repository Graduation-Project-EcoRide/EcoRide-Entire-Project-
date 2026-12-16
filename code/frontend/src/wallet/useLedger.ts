import { useState } from "react";
import { listTransactions, type WalletTransaction } from "../api/wallet";
import { useServerData } from "../realtime/useSocket";
import { MONEY_EVENTS } from "./useWallet";

/**
 * The wallet's ledger, newest first, 20 rows a page: the first page when the screen opens and when a money
 * notification arrives (and after a reconnect), more pages on `loadMore()`, and the first page again on `reload()`.
 */
export function useLedger() {
  const first = useServerData(() => listTransactions(1), { notifications: MONEY_EVENTS });
  const [more, setMore] = useState<{ firstPage: unknown; items: WalletTransaction[]; page: number; hasMore: boolean } | null>(null);
  const [moreError, setMoreError] = useState<unknown>(null);

  // pages after the first belong to the first page they followed: a fresh first page drops them
  const extra = more && more.firstPage === first.data ? more : null;
  const items = [...(first.data?.items ?? []), ...(extra?.items ?? [])];
  const hasMore = extra ? extra.hasMore : (first.data?.hasMore ?? false);
  const page = extra?.page ?? 1;

  const loadMore = async () => {
    try {
      const next = await listTransactions(page + 1);
      setMore({ firstPage: first.data, items: [...(extra?.items ?? []), ...next.items], page: page + 1, hasMore: next.hasMore });
    } catch (failure) {
      setMoreError(failure);
    }
  };

  return { items, hasMore, loading: first.loading, error: moreError ?? first.error, reload: async () => {
      setMoreError(null);
      await first.reload();
    }, loadMore };
}
