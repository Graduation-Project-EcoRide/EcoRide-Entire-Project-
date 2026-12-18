import { defineConfig, devices } from '@playwright/test';
import { WEB_URL } from './e2e/config';

/**
 * End-to-end tests (roadmap A-3.5): a real browser drives the real website against the real backend on ecoride_test.
 * The two widths are the ones every phase is checked at (A-3.6): 1280 px and 1024 px (the narrowest supported).
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false, // every test shares one database
  workers: 1,
  retries: 0,
  timeout: 60_000, // the first page load of a cold Vite server can take longer than the default 30 s
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    headless: process.env.HEADED !== '1', // HEADED=1 opens a visible browser to watch the test
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    reducedMotion: 'reduce', // the dashboard respects it, so the checks measure the settled page, not an animation in progress
    locale: 'en-GB',
    timezoneId: 'Asia/Amman',
  },
  // The narrow width runs first: its tests only read, so the seed's waiting items are all still there. The decisions (approve, reject)
  // are made once, at 1280, which runs second.
  projects: [
    { name: 'narrow-1024', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } } },
    { name: 'desktop-1280', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
});
