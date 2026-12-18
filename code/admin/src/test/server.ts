import { setupServer } from 'msw/node';

/** The mock of the admin API for the component tests. Tests add their handlers with `server.use(...)` (see `mockApi.ts`). */
export const server = setupServer();
