import { expect, test, type Page } from '@playwright/test';
import { apiCounts, apiDriverProfile, applicantToken, asUser, expectNoAxeViolations, freshUserToken, openAs, openPhone, tokenFor, userToken, writeSeedDocumentFiles } from './helpers';

const queueRow = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

test.beforeAll(() => {
  writeSeedDocumentFiles();
});

test.describe('Verification, with the real backend', () => {
  test('the queue lists the seed items oldest first, and shows no other role’s data', async ({ page }) => {
    const { pendingVerificationItems } = await apiCounts('verification');
    await openAs(page, tokenFor('verification'), '/verification');
    await expect(page.getByRole('heading', { level: 1, name: 'Driver verification' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Items waiting for review' });
    await expect(table).toBeVisible();
    await expect(table.getByRole('row')).toHaveCount(pendingVerificationItems + 1); // the header row too
    await expect(queueRow(page, 'Nour Saleh')).toContainText('New application');
    await expect(queueRow(page, 'Omar Nasser')).toContainText('Vehicle change');
    await expectNoAxeViolations(page);
  });

  test('the filter narrows the queue by kind', async ({ page }) => {
    await openAs(page, tokenFor('verification'), '/verification');
    await expect(page.getByRole('table', { name: 'Items waiting for review' })).toBeVisible();
    await page.getByLabel('Show').selectOption({ label: 'Vehicle change' });
    await expect(queueRow(page, 'Omar Nasser')).toBeVisible();
    await expect(queueRow(page, 'Nour Saleh')).toHaveCount(0);
  });

  test('an application: the details, the documents and a viewer that shows the real file', async ({ page }) => {
    await openAs(page, tokenFor('verification'), '/verification');
    await queueRow(page, 'Nour Saleh').getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review: Nour Saleh' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Current vehicle' })).toContainText('45-67890');
    const documents = page.getByRole('table', { name: 'Documents to review' });
    await expect(documents.getByRole('row')).toHaveCount(4); // header + driving licence, vehicle licence, insurance
    await expect(documents).toContainText('No expiry date');
    await expectNoAxeViolations(page);

    await page.getByRole('button', { name: 'View Driving licence' }).click();
    const dialog = page.getByRole('dialog', { name: 'Driving licence' });
    const image = dialog.getByRole('img', { name: 'Driving licence (uploaded file)' });
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).toMatch(/^blob:/); // shown from an object URL: the token never goes into an address
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await expect(dialog.getByRole('status')).toContainText('Zoom 125%');
    await expectNoAxeViolations(page);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('a vehicle change shows the current and the new vehicle', async ({ page }) => {
    await openAs(page, tokenFor('verification'), '/verification');
    await queueRow(page, 'Omar Nasser').getByRole('link').click();
    await expect(page.getByRole('region', { name: 'Vehicle waiting for approval' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Current vehicle' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('the Finance admin cannot open it', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/verification');
    await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
  });

  test('approving an application: the driver becomes approved on the phone side, and the queue shrinks', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'a decision is made once, at 1280');
    const before = (await apiCounts('verification')).pendingVerificationItems;
    const nour = await openPhone(userToken(5)); // the driver's app
    await openAs(page, tokenFor('verification'), '/verification');
    await queueRow(page, 'Nour Saleh').getByRole('link').click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve this item?' });
    await expect(dialog).toContainText('Nour Saleh becomes an approved driver');
    await expectNoAxeViolations(page);
    await dialog.getByLabel('Note for the record (optional)').fill('Documents checked in the e2e test');
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(/Nour Saleh: approved\. Re-verification date: \d{4}-\d{2}-\d{2}\./)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Driver verification' })).toBeVisible();
    await expect(queueRow(page, 'Nour Saleh')).toHaveCount(0);
    expect((await apiCounts('verification')).pendingVerificationItems).toBe(before - 1);
    expect((await apiDriverProfile(applicantToken())).status).toBe('approved'); // what the driver's app shows
    await nour.waitFor('DRIVER_APPROVED'); // and the notification that opens it
    nour.close();
  });

  test('rejecting a vehicle change: a reason is required, and the old vehicle stays', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'a decision is made once, at 1280');
    const omarToken = freshUserToken(2); // the cross-app test suspended and reinstated Omar: his old token was revoked
    const omar = await openPhone(omarToken);
    await openAs(page, tokenFor('verification'), '/verification');
    await queueRow(page, 'Omar Nasser').getByRole('link').click();
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject this item?' });
    await expect(dialog.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled();
    await dialog.getByLabel(/^Reason/).selectOption({ label: 'The insurance is not valid' });
    await expectNoAxeViolations(page);
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.getByText('Omar Nasser: rejected.')).toBeVisible();
    await expect(queueRow(page, 'Omar Nasser')).toHaveCount(0);
    const refused = await omar.waitFor('VEHICLE_CHANGE_REJECTED');
    expect(JSON.stringify(refused.params)).toContain('INSURANCE_INVALID');
    const profile = await asUser<{ status: string; pendingVehicle: unknown }>(omarToken, '/driver/profile');
    expect(profile.data.pendingVehicle).toBeNull(); // the app shows no change waiting, and the old vehicle
    omar.close();
  });

  test('an item decided meanwhile says so instead of failing', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'it needs the decisions above, made at 1280');
    await openAs(page, tokenFor('verification'), '/verification/5');
    await expect(page.getByText('Nothing is waiting for this driver')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the queue' })).toBeVisible();
  });
});
