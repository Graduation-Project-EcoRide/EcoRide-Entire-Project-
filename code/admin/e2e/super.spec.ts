import { expect, test } from '@playwright/test';
import { API_URL } from './config';
import { asUser, expectNoAxeViolations, openAs, openPhone, tokenFor, userToken } from './helpers';

const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(`${API_URL}/api/v1/admin${path}`, { headers: { Authorization: `Bearer ${tokenFor('super_admin')}` } });
  return ((await response.json()) as { data: T }).data;
};

test.describe('Super Admin, with the real backend', () => {
  test('the admin accounts, the settings, the broadcast form and the audit log open and pass axe', async ({ page }) => {
    await openAs(page, tokenFor('super_admin'), '/super/admins');
    const accounts = page.getByRole('table', { name: 'Admin accounts' });
    await expect(accounts).toBeVisible();
    await expect(accounts.getByRole('row').filter({ hasText: 'support_old' })).toContainText('Deactivated');
    await expect(accounts.getByRole('row').filter({ hasText: '(you)' })).not.toContainText('Deactivate');
    await expectNoAxeViolations(page);

    await page.goto('/super/settings');
    const settings = page.getByRole('table', { name: 'Settings' });
    await expect(settings.getByRole('row')).toHaveCount(9);
    await expect(settings.getByRole('row').filter({ hasText: 'Electric rate per km' })).toContainText('0.025 JOD/km');
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Change Electric rate per km' }).click();
    await expect(page.getByRole('dialog', { name: 'Change Electric rate per km?' })).toContainText('Rides that already exist keep their own rate');
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.goto('/super/broadcasts');
    await expect(page.getByRole('heading', { level: 1, name: 'Maintenance broadcasts' })).toBeVisible();
    await expectNoAxeViolations(page);

    await page.goto('/super/audit-log');
    await expect(page.getByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('the Support admin cannot open the Super Admin pages', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/super/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
  });

  test('create an admin, change a setting, announce maintenance, deactivate the new admin: each shows in the audit log', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'decisions are made once, at 1280');

    const sara = await openPhone(userToken(3)); // a signed-in app, which must hear about the setting and the maintenance without signing in again

    // create an admin, who can then sign in
    await openAs(page, tokenFor('super_admin'), '/super/admins');
    await page.getByLabel(/^Full name/).fill('E2E Finance');
    await page.getByLabel(/^Username/).fill('e2e_finance');
    await page.getByLabel(/^First password/).fill('Strong123');
    await page.getByLabel('Role').selectOption({ label: 'Finance' });
    await page.getByRole('button', { name: 'Create the account' }).click();
    await page.getByRole('dialog', { name: 'Create this admin account?' }).getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('E2E Finance can now sign in as e2e_finance.')).toBeVisible();
    const login = await fetch(`${API_URL}/api/v1/admin/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'e2e_finance', password: 'Strong123' }) });
    expect(login.status).toBe(200);

    // change a setting: the server keeps it, and the phones read it
    await page.goto('/super/settings');
    await page.getByRole('button', { name: 'Change Electric rate per km' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change Electric rate per km?' });
    await dialog.getByLabel(/^New value/).fill('0.031');
    await dialog.getByLabel(/^Reason/).fill('Changed in the e2e test');
    await dialog.getByRole('button', { name: 'Save the change' }).click();
    await expect(page.getByText('Electric rate per km changed from 0.025 to 0.031 JOD/km.')).toBeVisible();
    expect((await get<Record<string, string>>('/settings')).rate_per_km_electric).toBe('0.031');
    expect(await sara.waitForEvent('settings:updated')).toEqual({ key: 'rate_per_km_electric' });
    const rates = await asUser<{ ratesPerKm: { electric: string } }>(userToken(3), '/settings/public');
    expect(rates.data.ratesPerKm.electric).toBe('0.031'); // what the app shows after reloading

    // announce maintenance 3 days ahead (Jordan time)
    await page.goto('/super/broadcasts');
    const day = new Date(Date.now() + 3 * 24 * 3600_000).toISOString().slice(0, 10);
    await page.getByLabel(/^Message/).fill('Maintenance from the e2e test');
    await page.getByLabel(/^Date/).fill(day);
    await page.getByLabel(/^Start time/).fill('23:00');
    await expect(page.getByRole('region', { name: 'What users will see' })).toContainText('(Jordan time): Maintenance from the e2e test');
    await page.getByRole('button', { name: 'Send the announcement' }).click();
    await page.getByRole('dialog', { name: 'Send this announcement to every user?' }).getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(/^Sent\. A push was tried for \d+ phones?\.$/)).toBeVisible();
    const notice = await sara.waitFor('MAINTENANCE');
    expect(JSON.stringify(notice.params)).toContain('Maintenance from the e2e test');

    // deactivate the new admin
    await page.goto('/super/admins');
    await page.getByRole('button', { name: 'Deactivate E2E Finance' }).click();
    const off = page.getByRole('dialog', { name: 'Deactivate this admin?' });
    await off.getByLabel(/^Reason/).fill('Test account');
    await off.getByRole('button', { name: 'Deactivate' }).click();
    await expect(page.getByText('E2E Finance was deactivated.')).toBeVisible();
    const after = await fetch(`${API_URL}/api/v1/admin/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'e2e_finance', password: 'Strong123' }) });
    expect(after.status).toBeGreaterThanOrEqual(401);

    sara.close();

    // all four decisions are in the audit log, newest first
    await page.goto('/super/audit-log');
    const log = page.getByRole('table', { name: 'Audit log' });
    await expect(log.getByRole('row').nth(1)).toContainText('deactivate_admin');
    await expect(log).toContainText('rate_per_km_electric: 0.025 -> 0.031. Changed in the e2e test');
    await expect(log).toContainText('send_broadcast');
    await expect(log).toContainText('create_admin');
    await page.getByLabel('Action').fill('update_setting');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(log.getByRole('row').nth(1)).toContainText('update_setting');
    await expect(log).not.toContainText('create_admin');
    await expectNoAxeViolations(page);
  });
});
