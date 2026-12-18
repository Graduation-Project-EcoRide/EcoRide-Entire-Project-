import { expect, test, type Page } from '@playwright/test';
import { apiCounts, liveConnection, openAs, submitTicket, submitTopup, tokenFor } from './helpers';

const menuLink = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name, exact: true });

test.describe('the live layer, with the real backend', () => {
  test('Finance: a top-up submitted by a passenger shows in the badge, a toast and the home card, without a reload', async ({ page }) => {
    const before = (await apiCounts('finance')).pendingTopups;
    const connected = liveConnection(page);
    await openAs(page, tokenFor('finance'));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await connected;
    await page.evaluate(() => {
      (window as unknown as { __notReloaded: boolean }).__notReloaded = true; // a reload would lose it
    });

    await submitTopup('5.00');

    await expect(menuLink(page, 'Top-ups')).toHaveAccessibleDescription(new RegExp(`^${before + 1} waiting`));
    const toast = page.getByText('New top-up', { exact: true });
    await expect(toast).toBeVisible();
    await expect(page.getByText(/5\.00 JOD from user #3 is waiting for a decision\./)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Top-ups waiting' })).toContainText(String(before + 1));
    expect(await page.evaluate(() => (window as unknown as { __notReloaded?: boolean }).__notReloaded)).toBe(true);

    // the toast leads to the queue
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Top-ups' })).toBeVisible();
    await expect(page).toHaveURL(/\/finance\/topups$/);
  });

  test('Support: a ticket opened by a passenger shows in the badge and a toast, without a reload', async ({ page }) => {
    const before = (await apiCounts('support')).openTickets;
    const connected = liveConnection(page);
    await openAs(page, tokenFor('support'));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await connected;

    await submitTicket();

    await expect(menuLink(page, 'Support tickets')).toHaveAccessibleDescription(new RegExp(`^${before + 1} waiting`));
    await expect(page.getByText('New support ticket', { exact: true })).toBeVisible();
    await expect(page.getByText(/Account problem \(ticket #\d+\)\./)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Open support tickets' })).toContainText(String(before + 1));
  });

  test('the numbers on the home page and in the menu are the server’s own, for each role, after the load', async ({ page }) => {
    for (const role of ['finance', 'support', 'verification'] as const) {
      const counts = await apiCounts(role);
      await openAs(page, tokenFor(role));
      await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
      const waiting = role === 'finance' ? counts.pendingTopups : role === 'support' ? counts.openTickets : counts.pendingVerificationItems;
      const link = role === 'finance' ? 'Top-ups' : role === 'support' ? 'Support tickets' : 'Driver verification';
      if (waiting > 0) await expect(menuLink(page, link)).toHaveAccessibleDescription(new RegExp(`^${waiting} waiting`));
      else await expect(menuLink(page, link)).not.toHaveAccessibleDescription(/waiting/);
    }
  });

  test('Finance sees what is past the 4-hour target first (the seed has overdue top-ups)', async ({ page }) => {
    const { overdueTopups } = await apiCounts('finance');
    test.skip(overdueTopups === 0, 'the seed has no overdue top-up right now');
    await openAs(page, tokenFor('finance'));
    const alert = page.getByText(/past the 4-hour target\. Decide (it|them) first\./);
    await expect(alert).toBeVisible();
    // it is above the first card
    const alertBox = (await alert.boundingBox())!;
    const cardBox = (await page.getByRole('region', { name: 'Top-ups waiting' }).boundingBox())!;
    expect(alertBox.y).toBeLessThan(cardBox.y);
    await expect(page.getByRole('region', { name: 'Top-ups waiting' })).toContainText(`${overdueTopups} overdue`);
  });
});
