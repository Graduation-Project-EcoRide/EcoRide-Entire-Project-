import { expect, test, type Page } from '@playwright/test';
import { DEACTIVATED_ADMIN, SEED_ADMINS, SEED_PASSWORD, TOKEN_STORAGE_KEY, type SeedRole } from './config';
import { apiLogin, apiMe, apiMeStatus, createAdmin, expectNoAxeViolations, openAs, signInThroughThePage, tokenFor } from './helpers';

// The menu each role must see, in order (roadmap AD8). The test of the menu is deliberately separate from the website's own list.
const MENU: Record<SeedRole, string[]> = {
  super_admin: ['Home', 'Admins', 'Settings', 'Maintenance broadcasts', 'Audit log', 'Reports'],
  support: ['Home', 'Support tickets', 'Users', 'Reports'],
  finance: ['Home', 'Top-ups', 'Withdrawals', 'Transactions', 'Reports'],
  verification: ['Home', 'Driver verification', 'Reports'],
};
const ROLE_LABEL: Record<SeedRole, string> = { super_admin: 'Super Admin', support: 'Support', finance: 'Finance', verification: 'Verification' };
const ROLES = Object.keys(SEED_ADMINS) as SeedRole[];

// the label of each link (a badge with a number may sit beside it)
const menuOf = (page: Page) => page.getByRole('navigation', { name: 'Main menu' }).locator('.mantine-NavLink-label').allTextContents();

// A sign-in is one of the 20 the backend allows per 15 minutes, so the tests that really sign in run in one browser width only.
const signInTests = test.describe;

signInTests('signing in through the page', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the fixtures argument to be an object pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'real sign-ins are limited by the backend (20 per 15 minutes): one width is enough');
  });

  for (const role of ROLES) {
    test(`${role}: signs in and sees only its own menu`, async ({ page }) => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/sign-in$/); // signed out: sent to the sign-in page
      await signInThroughThePage(page, SEED_ADMINS[role], SEED_PASSWORD);
      await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
      expect(await menuOf(page)).toEqual(MENU[role]);
      const account = page.getByRole('button', { name: /Account menu/ });
      await expect(account).toContainText(ROLE_LABEL[role]);
      await expect(page).toHaveURL(/\/$/);
    });
  }

  test('a wrong password is refused without saying which part was wrong', async ({ page }) => {
    await page.goto('/sign-in');
    await signInThroughThePage(page, 'finance', 'Wrong1234');
    await expect(page.getByRole('alert')).toHaveText('The username or the password is wrong.');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_STORAGE_KEY)).toBeNull();
  });

  test('a deactivated admin cannot sign in', async ({ page }) => {
    await page.goto('/sign-in');
    await signInThroughThePage(page, DEACTIVATED_ADMIN, SEED_PASSWORD);
    await expect(page.getByRole('alert')).toHaveText('This admin account is deactivated. Ask a Super Admin.');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('after signing in, the admin lands on the page that was asked for', async ({ page }) => {
    await page.goto('/finance/topups');
    await expect(page).toHaveURL(/\/sign-in$/);
    await signInThroughThePage(page, 'finance', SEED_PASSWORD);
    await expect(page.getByRole('heading', { level: 1, name: 'Top-ups' })).toBeVisible();
    await expect(page).toHaveURL(/\/finance\/topups$/);
  });
});

test.describe('a session that is open', () => {
  test('survives a refresh, and the token is only in sessionStorage', async ({ page }) => {
    const token = tokenFor('support');
    await openAs(page, token, '/support/tickets');
    await expect(page.getByRole('heading', { level: 1, name: 'Support tickets' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Support tickets' })).toBeVisible();
    expect(await menuOf(page)).toEqual(MENU.support);
    // roadmap A-4.1: sessionStorage yes; localStorage, cookies and the address no
    expect(await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_STORAGE_KEY)).toBe(token);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.context().cookies()).toEqual([]);
    expect(page.url()).not.toContain(token);
  });

  for (const [role, path] of [
    ['support', '/finance/topups'],
    ['finance', '/support/users'],
    ['verification', '/super/settings'],
    ['super_admin', '/verification'],
  ] as [SeedRole, string][]) {
    test(`${role} sees "No access" on ${path}, and the menu stays its own`, async ({ page }) => {
      await openAs(page, tokenFor(role), path);
      await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
      expect(await menuOf(page)).toEqual(MENU[role]);
    });
  }

  test('a token the server does not accept ends the session with the message', async ({ page }) => {
    await openAs(page, 'not-a-real-token');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Your session ended. Sign in again.');
    expect(await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_STORAGE_KEY)).toBeNull();
  });

  test('"Log out" ends this session; a refresh stays signed out', async ({ page }) => {
    await openAs(page, tokenFor('verification'));
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('You are logged out.');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await page.goto('/verification');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe('the account panel, with the keyboard', () => {
  test('opens with Enter, reaches its buttons with Tab, closes with Escape and gives focus back to its button', async ({ page }) => {
    await openAs(page, tokenFor('support'));
    const toggle = page.getByRole('button', { name: /Account menu/ });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Change my password' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Log out', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
  });

  test('a dialog from it returns focus to the account button when it closes', async ({ page }) => {
    await openAs(page, tokenFor('support'));
    const toggle = page.getByRole('button', { name: /Account menu/ });
    await toggle.click();
    await page.getByRole('button', { name: 'Change my password' }).click();
    await expect(page.getByRole('dialog', { name: 'Change my password' })).toBeVisible();
    await expect(page.getByLabel('Current password')).toBeFocused(); // focus moves into the dialog
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Change my password' })).toBeHidden();
    await expect(toggle).toBeFocused();
  });
});

test.describe('"Log out everywhere"', () => {
  test('ends the session on every device: the other browser tab is signed out too (without a reload), and the old token is dead', async ({ page, browser }, testInfo) => {
    const username = `e2e_everywhere_${testInfo.project.name.replace(/\D/g, '')}`;
    await createAdmin(username, 'support');
    const { token } = await apiLogin(username, SEED_PASSWORD);
    expect(token).not.toBeNull();
    // two devices of the same admin
    const other = await (await browser.newContext()).newPage();
    await openAs(page, token!);
    await openAs(other, token!);
    await expect(other.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();

    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out everywhere' }).click();
    const dialog = page.getByRole('dialog', { name: 'Log out everywhere?' });
    await expect(dialog).toContainText('Every session of your account');
    await dialog.getByRole('button', { name: 'Log out everywhere' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('You were logged out everywhere. Sign in again.');

    expect(await apiMeStatus(token!)).toBe(401); // the server revoked the token
    // the other device finds out by itself, with no reload: the server closes its live connection, the reconnection is refused, and the
    // website checks and ends the session (roadmap A3, step 1)
    await expect(other.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible({ timeout: 20_000 });
    await expect(other.getByRole('status')).toHaveText('Your session ended. Sign in again.');
    await other.context().close();
  });

  test('can be cancelled', async ({ page }) => {
    await openAs(page, tokenFor('finance'));
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out everywhere' }).click();
    await page.getByRole('dialog', { name: 'Log out everywhere?' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog', { name: 'Log out everywhere?' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    expect(await apiMeStatus(tokenFor('finance'))).toBe(200);
  });
});

test.describe('"Change my password"', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the fixtures argument to be an object pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'real sign-ins are limited by the backend (20 per 15 minutes): one width is enough');
  });

  test('changes the password, keeps this session, and the old password stops working', async ({ page }) => {
    await createAdmin('e2e_password', 'finance');
    await page.goto('/sign-in');
    await signInThroughThePage(page, 'e2e_password', SEED_PASSWORD);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    const oldToken = (await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_STORAGE_KEY))!;

    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Change my password' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change my password' });
    await dialog.getByLabel('Current password').fill('Wrong1234');
    await dialog.getByLabel('New password', { exact: true }).fill('BrandNew456');
    await dialog.getByLabel('Repeat the new password').fill('BrandNew456');
    await dialog.getByRole('button', { name: 'Change password' }).click();
    await expect(dialog.getByText('The current password is wrong.')).toBeVisible(); // the server's answer, under the right field

    await dialog.getByLabel('Current password').fill(SEED_PASSWORD);
    await dialog.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Your password was changed. Your other sessions ended.')).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible(); // still signed in

    const newToken = (await page.evaluate((key) => sessionStorage.getItem(key), TOKEN_STORAGE_KEY))!;
    expect(newToken).not.toBe(oldToken);
    expect(await apiMeStatus(oldToken)).toBe(401); // the old token is dead
    expect((await apiMe(newToken)).username).toBe('e2e_password');
    await page.reload(); // the new token is what the page keeps
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();

    expect((await apiLogin('e2e_password', SEED_PASSWORD)).status).toBe(401);
    expect((await apiLogin('e2e_password', 'BrandNew456')).status).toBe(200);
  });
});

test.describe('accessibility in a real browser (colour contrast included)', () => {
  test('the sign-in page', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('the layout of each role', async ({ page }) => {
    for (const role of ROLES) {
      await openAs(page, tokenFor(role));
      await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
      await expectNoAxeViolations(page);
    }
  });

  test('the open account menu and the dialogs', async ({ page }) => {
    await openAs(page, tokenFor('super_admin'));
    await page.getByRole('button', { name: /Account menu/ }).click();
    await expect(page.getByRole('button', { name: 'Log out', exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Change my password' }).click();
    await expect(page.getByRole('dialog', { name: 'Change my password' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Change my password' })).toBeHidden();
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out everywhere' }).click();
    await expect(page.getByRole('dialog', { name: 'Log out everywhere?' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});
