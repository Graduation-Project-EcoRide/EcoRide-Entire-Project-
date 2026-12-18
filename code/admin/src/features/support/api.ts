import { client, unwrap } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';

export const PAGE_SIZE = 20;
export const TICKET_STATUSES = ['open', 'on_hold', 'escalated', 'resolved', 'merged'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const WORKING_STATUSES = ['open', 'on_hold', 'escalated'] as const;
export const TICKET_CATEGORIES = ['ride_dispute', 'payment_issue', 'cash_dispute', 'no_show_dispute', 'account_problem', 'system_review'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export const USER_STATUSES = ['inactive', 'active', 'suspended', 'banned', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface TicketFilters {
  status?: TicketStatus;
  category?: TicketCategory;
  priority?: 'normal' | 'high';
}
export interface UserFilters {
  q?: string;
  status?: UserStatus;
  isDriver?: boolean;
}

export const supportKeys = {
  tickets: (filters: TicketFilters, page: number) => [...queryKeys.tickets, 'list', filters, page] as const,
  ticket: (id: number) => [...queryKeys.tickets, 'item', id] as const,
  users: (filters: UserFilters, page: number) => [...queryKeys.users, 'list', filters, page] as const,
  user: (id: number) => [...queryKeys.users, 'item', id] as const,
  ride: (id: number) => [...queryKeys.rides, 'item', id] as const,
};

export const fetchTickets = async (filters: TicketFilters, page: number) =>
  await unwrap(client.GET('/api/v1/admin/support/tickets', { params: { query: { ...filters, page, pageSize: PAGE_SIZE } } }));
export const fetchTicket = async (id: number) => (await unwrap(client.GET('/api/v1/admin/support/tickets/{id}', { params: { path: { id } } }))).data;
export const setTicketStatus = async (id: number, status: 'open' | 'on_hold' | 'escalated', reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/tickets/{id}/status', { params: { path: { id } }, body: { status, reason } }))).data;
export const mergeTicket = async (id: number, intoTicketId: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/tickets/{id}/merge', { params: { path: { id } }, body: { intoTicketId, reason } }))).data;
export const resolveTicket = async (id: number, resolution: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/tickets/{id}/resolve', { params: { path: { id } }, body: { resolution } }))).data;

export const decideCash = async (bookingId: number, outcome: 'paid' | 'defaulted', reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/bookings/{id}/cash-decision', { params: { path: { id: bookingId } }, body: { outcome, reason } }))).data;
export const reverseNoShow = async (bookingId: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/bookings/{id}/reverse-no-show', { params: { path: { id: bookingId } }, body: { reason } }))).data;
export const reverseCompensation = async (bookingId: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/bookings/{id}/reverse-compensation', { params: { path: { id: bookingId } }, body: { reason } }))).data;
export const refundFare = async (bookingId: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/support/bookings/{id}/refund-fare', { params: { path: { id: bookingId } }, body: { reason } }))).data;

export const fetchUsers = async (filters: UserFilters, page: number) =>
  await unwrap(client.GET('/api/v1/admin/users', { params: { query: { ...filters, page, pageSize: PAGE_SIZE } } }));
export const fetchUser = async (id: number) => (await unwrap(client.GET('/api/v1/admin/users/{id}', { params: { path: { id } } }))).data;
export const suspendUser = async (id: number, reason: string) => (await unwrap(client.POST('/api/v1/admin/users/{id}/suspend', { params: { path: { id } }, body: { reason } }))).data;
export const banUser = async (id: number, reason: string) => (await unwrap(client.POST('/api/v1/admin/users/{id}/ban', { params: { path: { id } }, body: { reason } }))).data;
export const reinstateUser = async (id: number, reason: string) => (await unwrap(client.POST('/api/v1/admin/users/{id}/reinstate', { params: { path: { id } }, body: { reason } }))).data;

export const fetchRide = async (id: number) => (await unwrap(client.GET('/api/v1/admin/rides/{id}', { params: { path: { id } } }))).data;
export const forceCancelRide = async (id: number, reason: string) =>
  (await unwrap(client.POST('/api/v1/admin/rides/{id}/force-cancel', { params: { path: { id } }, body: { reason } }))).data;
