import type { ModuleId } from '../../app/modules';
import type { Counts } from './useCounts';

export interface Badge {
  /** What is waiting. */
  waiting: number;
  /** How many of them are past their target (only top-ups have one: 4 hours, FR03). */
  overdue: number;
}

/**
 * The badge of a menu item (roadmap A3, step 3), or null when the module has none or nothing is waiting. SOS is not counted (AD6);
 * the open disputes are part of the open tickets and are shown on the home page.
 */
export function badgeFor(id: ModuleId, counts: Counts | undefined): Badge | null {
  if (!counts) return null;
  const pick = (waiting: number, overdue = 0): Badge | null => (waiting > 0 ? { waiting, overdue } : null);
  switch (id) {
    case 'verification':
      return pick(counts.pendingVerificationItems);
    case 'topups':
      return pick(counts.pendingTopups, counts.overdueTopups);
    case 'withdrawals':
      return pick(counts.pendingWithdrawals);
    case 'tickets':
      return pick(counts.openTickets);
    case 'transactions':
    case 'users':
    case 'admins':
    case 'settings':
    case 'broadcasts':
    case 'auditLog':
    case 'reports':
      return null;
  }
}
