import { describe, expect, expectTypeOf, it } from 'vitest';
import type { components } from '../api/generated/schema';
import { ADMIN_ROLES, MODULES, canOpen, modulesFor, type AdminRole } from './modules';

describe('the roles', () => {
  it('are exactly the backend roles (compile-time and run-time)', () => {
    expectTypeOf<AdminRole>().toEqualTypeOf<components['schemas']['Admin']['role']>();
    expect([...ADMIN_ROLES].sort()).toEqual(['finance', 'super_admin', 'support', 'verification']);
  });
});

describe('the menu of each role (roadmap AD8, F40: no role is a superuser)', () => {
  const ids = (role: AdminRole) => modulesFor(role).map((m) => m.id);
  it('Super Admin: admins, settings, broadcasts, audit log and reports', () => {
    expect(ids('super_admin')).toEqual(['admins', 'settings', 'broadcasts', 'auditLog', 'reports']);
  });
  it('Support: tickets, users and reports', () => {
    expect(ids('support')).toEqual(['tickets', 'users', 'reports']);
  });
  it('Finance: top-ups, withdrawals, transactions and reports', () => {
    expect(ids('finance')).toEqual(['topups', 'withdrawals', 'transactions', 'reports']);
  });
  it('Verification: the driver queue and reports', () => {
    expect(ids('verification')).toEqual(['verification', 'reports']);
  });
  it('the Super Admin cannot do Support, Finance or Verification work', () => {
    for (const id of ['verification', 'topups', 'withdrawals', 'transactions', 'tickets', 'users'] as const) expect(canOpen('super_admin', id)).toBe(false);
  });
  it('every module has a different address and a phase of the roadmap', () => {
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(MODULES.length);
    for (const m of MODULES) expect(m.phase).toMatch(/^A\d+$/);
  });
});
