import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../api/queryKeys';
import { ADMIN_EVENTS, isAdminEvent } from './events';
import { INVALIDATES, invalidateFor } from './invalidation';

describe('the events', () => {
  it('are the six the backend sends to admins, and not the SOS one (roadmap AD6)', () => {
    expect([...ADMIN_EVENTS].sort()).toEqual(['admin:counts', 'admin:flag', 'admin:ticket', 'admin:topup_submitted', 'admin:verification_item', 'admin:withdrawal_requested']);
    expect(isAdminEvent('admin:sos')).toBe(false);
    expect(isAdminEvent('admin:counts')).toBe(true);
    expect(isAdminEvent('notification')).toBe(false);
  });
});

describe('which queries each event makes stale (roadmap A3, step 2)', () => {
  it('has an entry for every event', () => {
    expect(Object.keys(INVALIDATES).sort()).toEqual([...ADMIN_EVENTS].sort());
  });
  it.each([
    ['admin:verification_item', queryKeys.verification],
    ['admin:topup_submitted', queryKeys.topups],
    ['admin:withdrawal_requested', queryKeys.withdrawals],
    ['admin:ticket', queryKeys.tickets],
    ['admin:flag', queryKeys.tickets],
  ] as const)('%s invalidates its queue and the counts', (event, queue) => {
    expect(INVALIDATES[event]).toEqual([queue, queryKeys.counts]);
  });
  it('admin:counts invalidates only the counts', () => {
    expect(INVALIDATES['admin:counts']).toEqual([queryKeys.counts]);
  });
  it('never touches a queue that the event is not about', () => {
    const touched = (event: (typeof ADMIN_EVENTS)[number]) => INVALIDATES[event].map((k) => k[0]);
    expect(touched('admin:topup_submitted')).not.toContain('withdrawals');
    expect(touched('admin:ticket')).not.toContain('topups');
    expect(touched('admin:verification_item')).not.toContain('tickets');
  });
});

describe('invalidateFor', () => {
  it('marks every query under the keys of the event as stale, and no other', async () => {
    const queryClient = new QueryClient();
    const fresh = (key: readonly unknown[]) => queryClient.setQueryData(key, 'data');
    fresh([...queryKeys.topups, 'list']);
    fresh([...queryKeys.topups, 'oldest']);
    fresh(queryKeys.counts);
    fresh([...queryKeys.withdrawals, 'list']);
    fresh([...queryKeys.tickets, 'list']);
    const stale = () =>
      queryClient
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.isInvalidated)
        .map((q) => q.queryKey.join('/'))
        .sort();
    invalidateFor(queryClient, 'admin:topup_submitted');
    await vi.waitFor(() => {
      expect(stale()).toEqual(['counts', 'topups/list', 'topups/oldest']);
    });
  });
});
