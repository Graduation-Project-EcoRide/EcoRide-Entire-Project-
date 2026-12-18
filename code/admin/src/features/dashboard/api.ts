import { client, unwrap } from '../../api/client';

// The dashboard's reads (roadmap A3). The counts are the same for every admin; the "oldest waiting" of a queue is the first item of the
// queue the role handles (the server refuses another role's queue, so each role asks only for its own).
export const fetchCounts = async () => (await unwrap(client.GET('/api/v1/admin/dashboard/counts'))).data;

/** The oldest top-up waiting (the queue is oldest first). */
export const fetchOldestTopup = async () => (await unwrap(client.GET('/api/v1/admin/finance/topups'))).data[0] ?? null;

/** The oldest withdrawal request waiting. */
export const fetchOldestWithdrawal = async () => (await unwrap(client.GET('/api/v1/admin/finance/withdrawals'))).data[0] ?? null;

/** The driver item waiting longest (the queue is oldest first). */
export const fetchOldestVerificationItem = async () =>
  (await unwrap(client.GET('/api/v1/admin/verification/items', { params: { query: { page: 1, pageSize: 1 } } }))).data[0] ?? null;

/** The next ticket: high priority first, then the oldest (the order of the Support queue). */
export const fetchNextTicket = async () =>
  (await unwrap(client.GET('/api/v1/admin/support/tickets', { params: { query: { page: 1, pageSize: 1 } } }))).data[0] ?? null;
