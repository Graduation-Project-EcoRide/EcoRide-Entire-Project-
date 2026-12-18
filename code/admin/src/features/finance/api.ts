import { client, unwrap } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';

export const TOPUP_REJECT_REASONS = ['REFERENCE_NOT_FOUND', 'AMOUNT_MISMATCH', 'PROOF_UNCLEAR', 'OTHER'] as const;
export type TopupRejectReason = (typeof TOPUP_REJECT_REASONS)[number];

export const TRANSACTION_TYPES = ['topup', 'withdrawal', 'fare', 'deposit_forfeit', 'compensation', 'commission', 'debt_recovery', 'reversal'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export const TRANSACTION_STATUSES = ['pending', 'completed', 'rejected'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const PAGE_SIZE = 20;

export interface TransactionFilters {
  userId?: number;
  type?: TransactionType;
  status?: TransactionStatus;
  /** UTC ISO times (the start of a Jordan day) */
  from?: string;
  to?: string;
}

/** Query keys under the roots that live events refresh (realtime/invalidation.ts). */
export const financeKeys = {
  topups: [...queryKeys.topups, 'list'] as const,
  withdrawals: [...queryKeys.withdrawals, 'list'] as const,
  transactions: (filters: TransactionFilters, page: number) => [...queryKeys.transactions, 'list', filters, page] as const,
};

export const fetchTopups = async () => (await unwrap(client.GET('/api/v1/admin/finance/topups'))).data;
export const approveTopup = async (id: number) => (await unwrap(client.POST('/api/v1/admin/finance/topups/{id}/approve', { params: { path: { id } }, body: {} }))).data;
export const rejectTopup = async (id: number, reasonCode: TopupRejectReason, note: string) =>
  (await unwrap(client.POST('/api/v1/admin/finance/topups/{id}/reject', { params: { path: { id } }, body: note === '' ? { reasonCode } : { reasonCode, note } }))).data;

/** A withdrawal request as the queue shows it. The API description declares its fields as optional; the server always sends them. */
export interface Withdrawal {
  id: number;
  user: { id: number; fullName: string | null; phone: string | null };
  amount: string;
  payoutName: string;
  payoutAlias: string;
  requestedAt: string;
}

export const fetchWithdrawals = async (): Promise<Withdrawal[]> =>
  (await unwrap(client.GET('/api/v1/admin/finance/withdrawals'))).data.map((row) => ({
    id: row.id ?? 0,
    user: { id: row.user?.id ?? 0, fullName: row.user?.fullName ?? null, phone: row.user?.phone ?? null },
    amount: row.amount ?? '0.00',
    payoutName: row.payoutName ?? '—',
    payoutAlias: row.payoutAlias ?? '—',
    requestedAt: row.requestedAt ?? '',
  }));
export const completeWithdrawal = async (id: number) => (await unwrap(client.POST('/api/v1/admin/finance/withdrawals/{id}/complete', { params: { path: { id } }, body: {} }))).data;
export const rejectWithdrawal = async (id: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/finance/withdrawals/{id}/reject', { params: { path: { id } }, body: { reason } }))).data;
export const logTransferFailed = async (id: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/finance/withdrawals/{id}/transfer-failed', { params: { path: { id } }, body: { reason } }))).data;

export const fetchTransactions = async (filters: TransactionFilters, page: number) =>
  await unwrap(client.GET('/api/v1/admin/finance/transactions', { params: { query: { ...filters, page, pageSize: PAGE_SIZE } } }));
export const reverseTransaction = async (id: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/finance/transactions/{id}/reverse', { params: { path: { id } }, body: { reason } }))).data;
export const payoutBannedUser = async (userId: number, body: { payoutName: string; payoutAlias: string; reason: string }) =>
  (await unwrap(client.POST('/api/v1/admin/finance/users/{userId}/payout', { params: { path: { userId } }, body }))).data;
