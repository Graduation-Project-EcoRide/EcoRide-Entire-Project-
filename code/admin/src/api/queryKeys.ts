/**
 * The roots of every server-state query of the dashboard (roadmap A-2.5). A feature builds its own keys under its root, for example
 * `[...queryKeys.topups, 'list']`, and a real-time event invalidates the whole root (`realtime/invalidation.ts`), so a screen needs no
 * knowledge of the events. Add a root here when a new queue or list family appears.
 */
export const queryKeys = {
  counts: ['counts'] as const,
  verification: ['verification'] as const,
  topups: ['topups'] as const,
  withdrawals: ['withdrawals'] as const,
  transactions: ['transactions'] as const,
  users: ['users'] as const,
  rides: ['rides'] as const,
  tickets: ['tickets'] as const,
  admins: ['admins'] as const,
  reports: ['reports'] as const,
  settings: ['settings'] as const,
  auditLog: ['auditLog'] as const,
};
