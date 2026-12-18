import { describe, expect, it } from 'vitest';
import { MODULES } from '../../app/modules';
import { NO_COUNTS } from '../../test/auth';
import { badgeFor } from './badges';

const counts = { pendingVerificationItems: 4, pendingTopups: 3, overdueTopups: 1, pendingWithdrawals: 2, openTickets: 7, openDisputes: 3 };

describe('the badge of each menu item (roadmap A3, step 3)', () => {
  it('shows what is waiting in each queue', () => {
    expect(badgeFor('verification', counts)).toEqual({ waiting: 4, overdue: 0 });
    expect(badgeFor('topups', counts)).toEqual({ waiting: 3, overdue: 1 }); // pending and overdue
    expect(badgeFor('withdrawals', counts)).toEqual({ waiting: 2, overdue: 0 });
    expect(badgeFor('tickets', counts)).toEqual({ waiting: 7, overdue: 0 });
  });
  it('shows nothing for a queue that is empty, and nothing before the counts have arrived', () => {
    for (const id of ['verification', 'topups', 'withdrawals', 'tickets'] as const) {
      expect(badgeFor(id, NO_COUNTS)).toBeNull();
      expect(badgeFor(id, undefined)).toBeNull();
    }
  });
  it('shows nothing on a module that has no queue, even when something is counted', () => {
    for (const id of ['transactions', 'users', 'admins', 'settings', 'broadcasts', 'auditLog', 'reports'] as const) expect(badgeFor(id, counts)).toBeNull();
  });
  it('never counts SOS (roadmap AD6): the tickets badge is the open tickets, not tickets plus SOS', () => {
    expect(badgeFor('tickets', { ...counts, openDisputes: 99 })).toEqual({ waiting: 7, overdue: 0 });
  });
  it('has a rule for every module', () => {
    for (const module of MODULES) expect(() => badgeFor(module.id, counts)).not.toThrow();
  });
});
