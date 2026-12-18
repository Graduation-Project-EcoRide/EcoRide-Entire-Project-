import { client, unwrap } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';

export const REJECT_REASONS = ['DOCUMENT_UNREADABLE', 'DOCUMENT_EXPIRED', 'DETAILS_MISMATCH', 'NOT_ELECTRIC_OR_HYBRID', 'INSURANCE_INVALID', 'OTHER'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

/** The server's largest page: the queue is small, so one page normally holds all of it and the kind filter (made in the browser) sees every item. */
export const PAGE_SIZE = 100;

/** The query keys of the feature, all under the `verification` root so a live event refreshes them (realtime/invalidation.ts). */
export const verificationKeys = {
  list: (page: number) => [...queryKeys.verification, 'list', page] as const,
  item: (driverId: number) => [...queryKeys.verification, 'item', driverId] as const,
};

export const fetchQueue = async (page: number) =>
  await unwrap(client.GET('/api/v1/admin/verification/items', { params: { query: { page, pageSize: PAGE_SIZE } } }));

export const fetchItem = async (driverId: number) =>
  (await unwrap(client.GET('/api/v1/admin/verification/items/{driverId}', { params: { path: { driverId } } }))).data;

export const approveItem = async (driverId: number, note: string) =>
  (await unwrap(client.POST('/api/v1/admin/verification/items/{driverId}/approve', { params: { path: { driverId } }, body: note === '' ? {} : { note } }))).data;

export const rejectItem = async (driverId: number, reasonCode: RejectReason, note: string) =>
  (await unwrap(client.POST('/api/v1/admin/verification/items/{driverId}/reject', { params: { path: { driverId } }, body: note === '' ? { reasonCode } : { reasonCode, note } }))).data;
