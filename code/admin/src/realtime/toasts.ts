import { modulePath } from '../app/modules';
import { t } from '../i18n/en';
import { ticketCategoryLabel } from '../lib/labels';
import { payloadSchemas, type AdminEvent } from './events';

export interface ToastContent {
  title: string;
  message: string;
  /** Where the toast's "Open" button goes. */
  path: string;
}

/**
 * The toast for a new item of the admin's queue (roadmap A3, step 4), or null for an event that has none (`admin:counts`) or whose
 * payload is not what the backend documents. No sound, no browser notification: only this message, with a way to the queue.
 */
export function toastFor(event: AdminEvent, payload: unknown): ToastContent | null {
  switch (event) {
    case 'admin:verification_item': {
      const p = payloadSchemas[event].safeParse(payload);
      if (!p.success) return null;
      return { title: t.toast.verification[p.data.kind], message: t.toast.verificationText(p.data.driverId), path: modulePath('verification') };
    }
    case 'admin:topup_submitted': {
      const p = payloadSchemas[event].safeParse(payload);
      if (!p.success) return null;
      return { title: t.toast.topup, message: t.toast.topupText(p.data.amount, p.data.userId), path: modulePath('topups') };
    }
    case 'admin:withdrawal_requested': {
      const p = payloadSchemas[event].safeParse(payload);
      if (!p.success) return null;
      return { title: t.toast.withdrawal, message: t.toast.withdrawalText(p.data.amount, p.data.userId), path: modulePath('withdrawals') };
    }
    case 'admin:ticket': {
      const p = payloadSchemas[event].safeParse(payload);
      if (!p.success) return null;
      return { title: p.data.priority === 'high' ? t.toast.ticketHigh : t.toast.ticket, message: t.toast.ticketText(ticketCategoryLabel(p.data.category), p.data.ticketId), path: modulePath('tickets') };
    }
    case 'admin:flag': {
      const p = payloadSchemas[event].safeParse(payload);
      if (!p.success) return null;
      return { title: t.toast.flag, message: t.toast.flagText(p.data.driverId, p.data.ticketId), path: modulePath('tickets') };
    }
    case 'admin:counts':
      return null;
  }
}
