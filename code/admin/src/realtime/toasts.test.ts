import { describe, expect, it } from 'vitest';
import { toastFor } from './toasts';

describe('the toast of each event (roadmap A3, step 4)', () => {
  it('a driver application: names the kind, the driver, and goes to the verification queue', () => {
    expect(toastFor('admin:verification_item', { driverId: 5, kind: 'application' })).toEqual({ title: 'New driver application', message: 'Driver #5 is waiting for review.', path: '/verification' });
    expect(toastFor('admin:verification_item', { driverId: 5, kind: 'renewal' })?.title).toBe('Driver documents to renew');
    expect(toastFor('admin:verification_item', { driverId: 5, kind: 'vehicle_change' })?.title).toBe('Vehicle change to review');
  });
  it('a top-up: the amount as the server sent it, the user, and the top-ups page', () => {
    expect(toastFor('admin:topup_submitted', { transactionId: 34, userId: 12, amount: '10.00' })).toEqual({
      title: 'New top-up',
      message: '10.00 JOD from user #12 is waiting for a decision.',
      path: '/finance/topups',
    });
  });
  it('a withdrawal request goes to the withdrawals page', () => {
    expect(toastFor('admin:withdrawal_requested', { transactionId: 35, userId: 12, amount: '4.00' })).toEqual({
      title: 'New withdrawal request',
      message: '4.00 JOD requested by user #12.',
      path: '/finance/withdrawals',
    });
  });
  it('a ticket: its category in words, and a high priority says so', () => {
    expect(toastFor('admin:ticket', { ticketId: 9, category: 'cash_dispute' })).toEqual({ title: 'New support ticket', message: 'Cash payment dispute (ticket #9).', path: '/support/tickets' });
    expect(toastFor('admin:ticket', { ticketId: 9, category: 'payment_issue', priority: 'high' })?.title).toBe('New high-priority support ticket');
    expect(toastFor('admin:ticket', { ticketId: 9, category: 'something_new' })?.message).toBe('something_new (ticket #9).');
  });
  it('a flagged driver goes to the tickets', () => {
    expect(toastFor('admin:flag', { driverId: 3, ticketId: 9 })).toEqual({ title: 'Driver flagged', message: 'Driver #3 was flagged for late cancellations (ticket #9).', path: '/support/tickets' });
  });
  it('the counts event has no toast', () => {
    expect(toastFor('admin:counts', { pendingTopups: 1 })).toBeNull();
  });
  it('a payload that is not what the backend documents gives no toast (and never throws)', () => {
    for (const bad of [undefined, null, 'text', 5, {}, { driverId: '5', kind: 'application' }, { driverId: 5, kind: 'unknown' }]) {
      expect(toastFor('admin:verification_item', bad)).toBeNull();
    }
    expect(toastFor('admin:topup_submitted', { transactionId: 1, userId: 2, amount: 10 })).toBeNull(); // money is a string
    expect(toastFor('admin:ticket', { ticketId: 'x' })).toBeNull();
    expect(toastFor('admin:flag', { driverId: 1 })).toBeNull();
  });
});
