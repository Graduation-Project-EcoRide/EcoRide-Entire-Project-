/** The ports of the end-to-end stack. They differ from the development ports (3000 and 5173), so a test run never disturbs a dev server. */
export const API_PORT = 3100;
export const WEB_PORT = 5174;
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
/** The production build, served by `vite preview` with the production security headers (the CSP test). */
export const PREVIEW_PORT = 5175;
export const PREVIEW_URL = `http://localhost:${PREVIEW_PORT}`;

/** The seed admins of code/DataBase/seed.sql (password Test@1234, test data for ecoride_test only). */
export const SEED_PASSWORD = 'Test@1234';
export const SEED_ADMINS = {
  super_admin: 'super',
  support: 'support',
  finance: 'finance',
  verification: 'verification',
} as const;
export type SeedRole = keyof typeof SEED_ADMINS;

/** The seed passenger (Sara, `0791000003`) who plays "the phone" in the live tests: what she submits reaches the admin website. */
export const SEED_PASSENGER = { phone: '0791000003', password: SEED_PASSWORD };

/** Nour Saleh, user 5: her driver application (documents 13 to 15) waits in the seed. */
export const SEED_DRIVER_APPLICANT = { phone: '0791000005', userId: 5 };

/** The deactivated seed admin ('Former Support'): the sign-in must refuse it. */
export const DEACTIVATED_ADMIN = 'support_old';

/** Where the setup keeps the tokens of the four seed admins (git-ignored). The backend allows 20 sign-ins per 15 minutes per address, so a run signs each in once. */
export const TOKENS_FILE = 'e2e/.auth/tokens.json';

/** Where the website keeps the token (src/features/auth/tokenStorage.ts). */
export const TOKEN_STORAGE_KEY = 'ecoride.admin.token';

/** The seed users the cross-app tests listen as (their sockets): Layla and Omar (drivers), Sara and Khaled (passengers), Nour (applicant), Yousef (a driver with nothing waiting on him). */
export const SEED_USER_IDS = [1, 2, 3, 4, 5, 10] as const;
