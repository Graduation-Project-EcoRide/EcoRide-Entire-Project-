import { client, unwrap } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import type { DateRange } from './ranges';

export const reportKeys = {
  revenue: (r: DateRange) => [...queryKeys.reports, 'revenue', r.from, r.to] as const,
  activeUsers: (r: DateRange) => [...queryKeys.reports, 'active-users', r.from, r.to] as const,
  completedRides: (r: DateRange) => [...queryKeys.reports, 'completed-rides', r.from, r.to] as const,
  carbon: (r: DateRange) => [...queryKeys.reports, 'carbon', r.from, r.to] as const,
};

// only from and to are sent: the server refuses any other parameter
export const fetchRevenue = async (r: DateRange) => (await unwrap(client.GET('/api/v1/admin/reports/revenue', { params: { query: { from: r.from, to: r.to } } }))).data;
export const fetchActiveUsers = async (r: DateRange) => (await unwrap(client.GET('/api/v1/admin/reports/active-users', { params: { query: { from: r.from, to: r.to } } }))).data;
export const fetchCompletedRides = async (r: DateRange) => (await unwrap(client.GET('/api/v1/admin/reports/completed-rides', { params: { query: { from: r.from, to: r.to } } }))).data;
export const fetchCarbon = async (r: DateRange) => (await unwrap(client.GET('/api/v1/admin/reports/carbon', { params: { query: { from: r.from, to: r.to } } }))).data;
