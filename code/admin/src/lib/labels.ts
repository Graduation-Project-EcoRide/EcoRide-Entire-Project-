/** Readable names for the values the backend sends as codes. One place, so every screen names things the same way. */
export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  ride_dispute: 'Ride dispute',
  payment_issue: 'Payment issue',
  cash_dispute: 'Cash payment dispute',
  no_show_dispute: 'No-show dispute',
  account_problem: 'Account problem',
  sos: 'Emergency',
  system_review: 'System review',
};

export const ticketCategoryLabel = (category: string): string => TICKET_CATEGORY_LABELS[category] ?? category;
