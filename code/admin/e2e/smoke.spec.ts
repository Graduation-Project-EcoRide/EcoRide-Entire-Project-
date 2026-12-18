import { expect, test } from '@playwright/test';
import { SEED_ADMINS, type SeedRole } from './config';
import { apiMe, openAs, tokenFor } from './helpers';

test.describe('the stack', () => {
  // The global setup signed the four seed admins in once; this proves the seeded database and the roles.
  for (const role of Object.keys(SEED_ADMINS) as SeedRole[]) {
    test(`the seed admin "${SEED_ADMINS[role]}" is ${role} on the server`, async () => {
      expect(await apiMe(tokenFor(role))).toMatchObject({ username: SEED_ADMINS[role], role });
    });
  }
});

test.describe('the website', () => {
  test('moves between pages through the menu, and an unknown address shows "Page not found"', async ({ page }) => {
    await openAs(page, tokenFor('finance'));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Top-ups' }).click();
    await expect(page).toHaveURL(/\/finance\/topups$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Top-ups' })).toBeVisible();
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });

  test('can reach the backend from the browser (CORS allows the website)', async ({ page }) => {
    await page.goto('/sign-in');
    const status = await page.evaluate(async () => (await fetch('http://localhost:3100/api/v1/health')).status);
    expect(status).toBe(200);
  });

  test('the layout at this width', async ({ page }, info) => {
    await openAs(page, tokenFor('super_admin'));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await page.screenshot({ path: `test-results/home-${info.project.name}.png`, fullPage: true });
  });
});
