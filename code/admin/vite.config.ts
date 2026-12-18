import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Development: http://localhost:5173 (the backend allows that origin in CORS_ORIGINS).
export default defineConfig({
  plugins: [react()],
  // the end-to-end run starts its own dev server beside yours, with its own dependency cache so the two never rewrite each other's
  cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
  server: { port: 5173, strictPort: true },
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    fileParallelism: false, // starting many workers at once sometimes failed every file with "failed to find the runner" on this machine
    restoreMocks: true,
    testTimeout: 15_000, // a few tests wait for the app's own retries of a failed request
  },
});
