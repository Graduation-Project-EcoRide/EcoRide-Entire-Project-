/**
 * Roadmap A10 (security): the production build, served with the production headers (`vite preview`, deploy/securityHeaders.ts), works
 * with the Content-Security-Policy on, sends every header, and the policy really blocks what it should.
 */
import { expect, test, type Page } from '@playwright/test';
import { PREVIEW_URL } from './config';
import { liveConnection, openAs, tokenFor } from './helpers';

test.use({ baseURL: PREVIEW_URL });

/** The policy violations the browser reports while `fn` runs (an empty list means the policy never got in the way). */
async function violationsDuring(page: Page, fn: () => Promise<void>): Promise<string[]> {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} blocked ${event.blockedURI}`);
    });
  });
  await fn();
  return page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

test.describe('the production build with the production headers', () => {
  test('sends the security headers', async ({ page }) => {
    const response = await page.goto('/sign-in');
    const headers = response?.headers() ?? {};
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('no-referrer');
  });

  test('every role can use its pages with the policy on, and the policy never gets in the way', async ({ page }) => {
    const violations = await violationsDuring(page, async () => {
      await openAs(page, tokenFor('finance'), '/finance/topups');
      await expect(page.getByRole('table', { name: 'Top-ups waiting' })).toBeVisible();
      await page.getByRole('button', { name: 'Approve CQ-100009' }).click(); // a dialog: Mantine's styles are inline
      await expect(page.getByRole('dialog', { name: 'Approve this top-up?' })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.goto('/reports'); // the chart draws SVG with inline styles
      await page.getByLabel('From (date)').fill('2026-10-01');
      await page.getByLabel('To (date, included)').fill('2026-12-31');
      await page.getByRole('button', { name: 'Show the reports' }).click();
      await expect(page.getByRole('region', { name: 'Revenue' })).toBeVisible();
      await expect(page.getByRole('table', { name: 'By month' })).toBeVisible();
      const connected = liveConnection(page); // the live socket: connect-src must allow it
      await openAs(page, tokenFor('verification'), '/verification');
      await expect(page.getByRole('heading', { level: 1, name: 'Driver verification' })).toBeVisible();
      await connected;
    });
    expect(violations).toEqual([]);
  });

  test('the policy blocks an inline script (what an attack through user text would need)', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/support/tickets');
    await expect(page.getByRole('heading', { level: 1, name: 'Support tickets' })).toBeVisible();
    const ran = await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.__injected = true';
      document.body.append(script);
      return (window as unknown as { __injected?: boolean }).__injected === true;
    });
    expect(ran).toBe(false);
  });

  test('the token is only in sessionStorage, never in localStorage, a cookie or the address', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/support/tickets');
    await expect(page.getByRole('heading', { level: 1, name: 'Support tickets' })).toBeVisible();
    const where = await page.evaluate(() => ({
      local: JSON.stringify(Object.entries(localStorage)),
      session: JSON.stringify(Object.entries(sessionStorage)),
      cookie: document.cookie,
      url: location.href,
    }));
    expect(where.session).toContain('eyJ');
    expect(where.local).not.toContain('eyJ');
    expect(where.cookie).not.toContain('eyJ');
    expect(where.url).not.toContain('eyJ');
  });
});
