import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { API_URL, type SeedRole } from './config';
import { expectNoAxeViolations, openAs, tokenFor } from './helpers';

// The seed's completed rides and ledger are in October and November 2026.
const FROM = '2026-10-01';
const TO = '2026-12-31';

async function api<T>(role: SeedRole, path: string): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1/admin/reports/${path}?from=${FROM}&to=${TO}`, { headers: { Authorization: `Bearer ${tokenFor(role)}` } });
  return ((await response.json()) as { data: T }).data;
}

async function pickRange(page: Page): Promise<void> {
  await page.getByLabel('From (date)').fill(FROM);
  await page.getByLabel('To (date, included)').fill(TO);
  await page.getByRole('button', { name: 'Show the reports' }).click();
}

test.describe('Reports, with the real backend', () => {
  test('Finance reads all four reports and the numbers are the server\'s', async ({ page }) => {
    const rides = await api<{ total: number; byVehicleType: { electric?: number; hybrid?: number } }>('finance', 'completed-rides');
    const revenue = await api<{ revenue: string; ridesCharged: number }>('finance', 'revenue');
    const users = await api<{ activeUsers: number }>('finance', 'active-users');
    expect(rides.total).toBeGreaterThan(0); // the seed has completed rides in this range

    await openAs(page, tokenFor('finance'), '/reports');
    await pickRange(page);
    const ridesCard = page.getByRole('region', { name: 'Completed rides' });
    await expect(ridesCard.getByRole('row', { name: /^Total/ })).toContainText(String(rides.total));
    await expect(ridesCard.getByRole('row', { name: /^Electric/ })).toContainText(String(rides.byVehicleType.electric ?? 0));
    await expect(page.getByRole('region', { name: 'Revenue' })).toContainText(`${revenue.revenue} JOD`);
    await expect(page.getByRole('region', { name: 'Revenue' }).getByRole('table', { name: 'By month' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Active users' })).toContainText(String(users.activeUsers));
    await expect(page.getByRole('region', { name: 'Carbon reduction' }).getByRole('table', { name: 'Rides in the range' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('Support reads three reports; revenue is not offered', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/reports');
    await pickRange(page);
    await expect(page.getByRole('region', { name: 'Completed rides' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Revenue' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a range with nothing in it says so', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/reports');
    await page.getByLabel('From (date)').fill('2020-01-01');
    await page.getByLabel('To (date, included)').fill('2020-01-31');
    await page.getByRole('button', { name: 'Show the reports' }).click();
    await expect(page.getByText('No data in this range.')).toHaveCount(4);
  });

  test('the CSV file holds the table on the screen', async ({ page }) => {
    const rides = await api<{ total: number }>('super_admin', 'completed-rides');
    await openAs(page, tokenFor('super_admin'), '/reports');
    await pickRange(page);
    await expect(page.getByRole('region', { name: 'Completed rides' }).getByRole('row', { name: /^Total/ })).toContainText(String(rides.total));
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save as CSV: Completed rides' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`completed-rides-${FROM}-to-${TO}.csv`);
    const text = readFileSync((await file.path()), 'utf8');
    expect(text).toContain('Vehicle type,Rides');
    expect(text).toContain(`Total,${String(rides.total)}`);
  });
});
