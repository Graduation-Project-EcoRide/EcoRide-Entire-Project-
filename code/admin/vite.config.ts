import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { securityHeaders } from './deploy/securityHeaders';

// Development: http://localhost:5173 (the backend allows that origin in CORS_ORIGINS).
export default defineConfig(({ mode }) => {
  const apiOrigin = process.env.VITE_API_BASE_URL ?? loadEnv(mode, process.cwd(), 'VITE_')['VITE_API_BASE_URL'] ?? 'http://localhost:3000';
  return {
    plugins: [react()],
    // the end-to-end run starts its own dev server beside yours, with its own dependency cache so the two never rewrite each other's
    cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
    server: { port: 5173, strictPort: true },
    build: { sourcemap: false },
    // `npm run preview` serves the build with the production security headers, for the API origin the build was made for
    preview: { headers: securityHeaders(apiOrigin) },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'deploy/**/*.test.ts'],
      css: false,
      fileParallelism: false, // starting many workers at once sometimes failed every file with "failed to find the runner" on this machine
      restoreMocks: true,
      testTimeout: 15_000, // a few tests wait for the app's own retries of a failed request
    },
  };
});
