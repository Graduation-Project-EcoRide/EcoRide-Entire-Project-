/** The server's rule for a payout name: four names (`finance.routes.js`). */
export const isFullLegalName = (name: string): boolean => name.trim().split(/\s+/).filter(Boolean).length >= 4;
