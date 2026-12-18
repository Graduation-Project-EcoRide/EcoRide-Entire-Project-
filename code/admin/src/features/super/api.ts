import { client, unwrap } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';

export const PAGE_SIZE = 20;
export const ADMIN_ROLES = ['super_admin', 'support', 'finance', 'verification'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/** The 8 settings in the order the Super Admin reads them; the texts are in i18n (`t.super.settings.items`). */
export const SETTING_KEYS = ['rate_per_km_electric', 'rate_per_km_hybrid', 'commission_per_ride', 'driver_min_balance', 'match_radius_km', 'ef_electric', 'ef_hybrid', 'ef_petrol'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/**
 * The server's rule for each setting (`RULES` in code/backend/src/services/settingsService.js). The server is the judge; this only
 * tells the admin before the request. A test compares these with the backend's own rules.
 */
export const SETTING_RULES: Record<SettingKey, { pattern: RegExp; positive: boolean }> = {
  rate_per_km_electric: { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true },
  rate_per_km_hybrid: { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true },
  ef_petrol: { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true },
  ef_hybrid: { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true },
  ef_electric: { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true },
  commission_per_ride: { pattern: /^\d{1,3}(\.\d{1,2})?$/, positive: false },
  driver_min_balance: { pattern: /^\d{1,4}(\.\d{1,2})?$/, positive: false },
  match_radius_km: { pattern: /^\d{1,2}(\.\d{1,3})?$/, positive: true },
};

export interface AuditFilters {
  adminId?: number;
  action?: string;
  targetType?: string;
  targetId?: number;
  from?: string;
  to?: string;
}

export const superKeys = {
  admins: (page: number) => [...queryKeys.admins, 'list', page] as const,
  settings: [...queryKeys.settings, 'all'] as const,
  audit: (filters: AuditFilters, page: number) => [...queryKeys.auditLog, 'list', filters, page] as const,
};

export const fetchAdmins = async (page: number) => await unwrap(client.GET('/api/v1/admin/admins', { params: { query: { page, pageSize: PAGE_SIZE } } }));
export const createAdmin = async (body: { fullName: string; username: string; password: string; role: AdminRole }) =>
  (await unwrap(client.POST('/api/v1/admin/admins', { body }))).data;
export const deactivateAdmin = async (id: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/admins/{id}/deactivate', { params: { path: { id } }, body: { reason } }))).data;

export const fetchSettings = async () => (await unwrap(client.GET('/api/v1/admin/settings'))).data;
export const updateSetting = async (key: string, value: string, reason: string) =>
  (await unwrap(client.PUT('/api/v1/admin/settings/{key}', { params: { path: { key } }, body: { value, reason } }))).data;

export const sendBroadcast = async (message: string, downtimeStartsAt: string) =>
  (await unwrap(client.POST('/api/v1/admin/broadcasts', { body: { message, downtimeStartsAt } }))).data;

export const fetchAudit = async (filters: AuditFilters, page: number) =>
  await unwrap(client.GET('/api/v1/admin/audit-log', { params: { query: { ...filters, page, pageSize: PAGE_SIZE } } }));
