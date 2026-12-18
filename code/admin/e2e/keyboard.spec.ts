/**
 * Roadmap A10 (accessibility): a keyboard-only walk through each role's modules in a real browser. Every stop of the Tab key must have a
 * name a screen reader can say and a visible focus ring; the first stop skips the menu; a dialog takes the focus, keeps it, and gives
 * it back to the button that opened it.
 */
import { expect, test, type Page } from '@playwright/test';
import { openAs, submitTopup, tokenFor } from './helpers';
import type { SeedRole } from './config';

const MODULES: Record<SeedRole, string[]> = {
  super_admin: ['/super/admins', '/super/settings', '/super/broadcasts', '/super/audit-log', '/reports'],
  support: ['/support/tickets', '/support/users', '/reports'],
  finance: ['/finance/topups', '/finance/withdrawals', '/finance/transactions', '/reports'],
  verification: ['/verification', '/reports'],
};

interface Stop {
  name: string;
  tag: string;
  ring: boolean;
}

/** What the browser says about the element that has the focus now: its accessible name (as the page computes it) and whether a ring shows. */
async function focused(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { name: '', tag: 'body', ring: false };
    const labelledBy = el.getAttribute('aria-labelledby');
    const labelFromIds = labelledBy ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
    const labels = Array.from((el as HTMLInputElement).labels ?? []).map((l) => l.textContent).join(' ');
    const name = el.getAttribute('aria-label') || labelFromIds || labels || el.getAttribute('title') || el.textContent;
    const style = getComputedStyle(el);
    const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || (style.boxShadow !== 'none' && style.boxShadow !== '') || el.matches('input, textarea, select');
    return { name: name.trim(), tag: el.tagName.toLowerCase(), ring };
  });
}

async function tabThrough(page: Page, max: number): Promise<Stop[]> {
  const stops: Stop[] = [];
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press('Tab');
    stops.push(await focused(page));
  }
  return stops;
}

test.describe('the keyboard, with the real backend', () => {
  for (const role of Object.keys(MODULES) as SeedRole[]) {
    test(`${role}: every stop of the Tab key has a name and a visible ring, on every page of the role`, async ({ page }) => {
      for (const route of MODULES[role]) {
        await openAs(page, tokenFor(role), route);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const stops = await tabThrough(page, 40);
        expect(stops[0]?.name, 'the first stop is the skip link').toBe('Skip to the main content');
        expect(stops.filter((s) => s.tag !== 'body').length, 'the walk really visited controls').toBeGreaterThan(10);
        const problems = stops.map((s, i) => ({ ...s, i })).filter((s) => s.tag !== 'body' && (s.name === '' || !s.ring));
        expect(problems, `${route}: ${JSON.stringify(problems)}`).toEqual([]);
      }
    });
  }

  test('the first stop is "Skip to the main content", and it moves the focus past the menu', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/finance/topups');
    await expect(page.getByRole('table', { name: 'Top-ups waiting' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to the main content' })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Skip to the main content' })).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
    await page.keyboard.press('Tab');
    // the next stop is inside the page, not the menu
    expect(await page.evaluate(() => document.getElementById('main')?.contains(document.activeElement))).toBe(true);
  });

  test('a dialog takes the focus, keeps it inside, closes with Escape and gives the focus back', async ({ page }) => {
    const reference = await submitTopup('2.00'); // a top-up of its own: the seed ones may have been decided by the tests before this one
    await openAs(page, tokenFor('finance'), '/finance/topups');
    const opener = page.getByRole('button', { name: `Reject ${reference}` });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Reject this top-up?' });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true);
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null), `Tab ${String(i + 1)} left the dialog`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('a table and a dialog have names a screen reader reads', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/support/tickets');
    await expect(page.getByRole('table', { name: 'Support tickets' })).toBeVisible();
    const headers = await page.getByRole('table', { name: 'Support tickets' }).getByRole('columnheader').count();
    expect(headers).toBeGreaterThan(3);
    await page.getByRole('link', { name: /Open ticket/ }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: /Ticket #/ })).toBeVisible();
    await page.getByRole('button', { name: 'Resolve', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Resolve this ticket?' })).toBeVisible();
  });
});
