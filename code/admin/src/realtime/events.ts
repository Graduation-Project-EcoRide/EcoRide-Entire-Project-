import { z } from 'zod';

/**
 * The events the backend sends to admins (`code/backend/docs/socket-events.md`, "Admin events"). Their payloads come over the network,
 * so each is checked before it is used: a payload that does not match still refreshes the data (invalidation needs no payload) but
 * produces no toast.
 *
 * SOS was removed from the app and the backend (roadmap AD6, F57): there is no `admin:sos` event.
 */
export const ADMIN_EVENTS = ['admin:verification_item', 'admin:topup_submitted', 'admin:withdrawal_requested', 'admin:ticket', 'admin:flag', 'admin:counts'] as const;
export type AdminEvent = (typeof ADMIN_EVENTS)[number];

export const payloadSchemas = {
  'admin:verification_item': z.object({ driverId: z.number(), kind: z.enum(['application', 'renewal', 'vehicle_change']) }),
  'admin:topup_submitted': z.object({ transactionId: z.number(), userId: z.number(), amount: z.string() }),
  'admin:withdrawal_requested': z.object({ transactionId: z.number(), userId: z.number(), amount: z.string() }),
  'admin:ticket': z.object({ ticketId: z.number(), category: z.string(), priority: z.string().optional() }),
  'admin:flag': z.object({ driverId: z.number(), ticketId: z.number() }),
  'admin:counts': z.object({}).loose(),
} satisfies Record<AdminEvent, z.ZodType>;

export const isAdminEvent = (name: string): name is AdminEvent => (ADMIN_EVENTS as readonly string[]).includes(name);
