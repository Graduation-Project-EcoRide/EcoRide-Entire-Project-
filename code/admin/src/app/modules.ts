import { t } from '../i18n/en';

/** The four roles of the backend (FR04); the same values as `components['schemas']['Admin']['role']` in the generated types. */
export type AdminRole = 'super_admin' | 'support' | 'finance' | 'verification';
export const ADMIN_ROLES: readonly AdminRole[] = ['super_admin', 'support', 'finance', 'verification'];

export type ModuleId =
  | 'verification'
  | 'topups'
  | 'withdrawals'
  | 'transactions'
  | 'tickets'
  | 'users'
  | 'admins'
  | 'settings'
  | 'broadcasts'
  | 'auditLog'
  | 'reports';

export interface AdminModule {
  id: ModuleId;
  label: string;
  path: string;
  /** The phase of the roadmap that builds the page (shown on its placeholder until then). */
  phase: string;
  /** The roles that may open it (roadmap AD8, mirroring the backend's role guards, F40). The server decides; this only shapes the UI. */
  roles: readonly AdminRole[];
}

/** One entry per page of the menu, in the order of the menu. */
export const MODULES: readonly AdminModule[] = [
  { id: 'verification', label: t.nav.verification, path: '/verification', phase: 'A4', roles: ['verification'] },
  { id: 'topups', label: t.nav.topups, path: '/finance/topups', phase: 'A5', roles: ['finance'] },
  { id: 'withdrawals', label: t.nav.withdrawals, path: '/finance/withdrawals', phase: 'A5', roles: ['finance'] },
  { id: 'transactions', label: t.nav.transactions, path: '/finance/transactions', phase: 'A5', roles: ['finance'] },
  { id: 'tickets', label: t.nav.tickets, path: '/support/tickets', phase: 'A6', roles: ['support'] },
  { id: 'users', label: t.nav.users, path: '/support/users', phase: 'A6', roles: ['support'] },
  { id: 'admins', label: t.nav.admins, path: '/super/admins', phase: 'A7', roles: ['super_admin'] },
  { id: 'settings', label: t.nav.settings, path: '/super/settings', phase: 'A7', roles: ['super_admin'] },
  { id: 'broadcasts', label: t.nav.broadcasts, path: '/super/broadcasts', phase: 'A7', roles: ['super_admin'] },
  { id: 'auditLog', label: t.nav.auditLog, path: '/super/audit-log', phase: 'A7', roles: ['super_admin'] },
  // any role may open the reports page; which of the four reports it shows depends on the role (revenue: Finance and Super Admin)
  { id: 'reports', label: t.nav.reports, path: '/reports', phase: 'A8', roles: ADMIN_ROLES },
];

/** The modules a role sees in its menu. */
export const modulesFor = (role: AdminRole): AdminModule[] => MODULES.filter((m) => m.roles.includes(role));

/** The address of a module's page. */
export const modulePath = (id: ModuleId): string => {
  const found = MODULES.find((m) => m.id === id);
  if (!found) throw new RangeError(`No module ${id}`);
  return found.path;
};

export const canOpen = (role: AdminRole, id: ModuleId): boolean => MODULES.some((m) => m.id === id && m.roles.includes(role));
