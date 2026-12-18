import { expect, test } from '@playwright/test';
import { API_URL } from './config';
import { asUser, expectNoAxeViolations, openAs, openPhone, tokenFor, userToken } from './helpers';

const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(`${API_URL}/api/v1/admin${path}`, { headers: { Authorization: `Bearer ${tokenFor('support')}` } });
  return ((await response.json()) as { data: T }).data;
};

test.describe('Support, with the real backend', () => {
  test('the queue shows the high-priority ticket in words, and the detail page shows the dispute', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/support/tickets');
    const table = page.getByRole('table', { name: 'Support tickets' });
    await expect(table).toBeVisible();
    await expect(table.getByRole('row').filter({ hasText: 'Ride dispute' })).toContainText('High priority');
    await expectNoAxeViolations(page);

    await page.getByRole('link', { name: 'Open ticket 2' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ticket #2' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Decide the cash dispute' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('a user file and a ride file open from the lists, and the dialogs pass axe', async ({ page }) => {
    await openAs(page, tokenFor('support'), '/support/users');
    await expect(page.getByRole('link', { name: /Rami Odeh/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('link', { name: /Rami Odeh/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rami Odeh' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reinstate' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Reinstate' }).click();
    await expect(page.getByRole('dialog', { name: 'Reinstate this account?' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.goto('/support/rides/4');
    await expect(page.getByRole('heading', { level: 1, name: 'Ride #4' })).toBeVisible();
    await page.getByRole('button', { name: 'Force-cancel this ride' }).click();
    await expect(page.getByRole('dialog', { name: 'Force-cancel this ride?' })).toContainText('2 pending, accepted or on-board bookings');
    await expectNoAxeViolations(page);
  });

  test('the Finance admin cannot open the Support pages', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/support/tickets');
    await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
  });

  test('resolve a ticket, decide the cash dispute, reinstate a driver and force-cancel a ride', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'decisions are made once, at 1280');

    const khaled = await openPhone(userToken(4)); // the apps of the people these decisions are about
    const layla = await openPhone(userToken(1));

    // resolve ticket 1
    await openAs(page, tokenFor('support'), '/support/tickets/1');
    await page.getByRole('button', { name: 'Resolve', exact: true }).click();
    const resolve = page.getByRole('dialog');
    await resolve.getByRole('button', { name: /^Resolve/ }).click();
    await expect(resolve.getByText('A reason is required.')).toBeVisible();
    await resolve.getByLabel(/^Resolution/).fill('Checked and fixed in the e2e test');
    await resolve.getByRole('button', { name: /^Resolve/ }).click();
    await expect(page.getByText('Ticket #1 is now Resolved.')).toBeVisible();
    expect((await get<{ ticket: { status: string; resolution: string } }>('/support/tickets/1')).ticket).toMatchObject({ status: 'resolved', resolution: 'Checked and fixed in the e2e test' });

    // the cash dispute of booking 14: the passenger did pay
    await page.goto('/support/tickets/2');
    await page.getByRole('button', { name: 'Decide the cash dispute' }).click();
    const cash = page.getByRole('dialog');
    await cash.getByLabel(/^Decision/).selectOption({ label: 'Paid (release the deposit)' });
    await cash.getByLabel(/^Reason/).fill('The chat shows the cash was handed over');
    await cash.getByRole('button', { name: 'Record the decision' }).click();
    await expect(page.getByText('Recorded: Paid (release the deposit).')).toBeVisible();
    const decided = await get<{ booking: { paymentStatus: string } | null }>('/support/tickets/2');
    expect(decided.booking?.paymentStatus).toBe('paid');
    await khaled.waitFor('FARE_PAID'); // the passenger's app: paid, with the booking:updated event
    expect(await khaled.waitForEvent('booking:updated')).toMatchObject({ bookingId: 14, paymentStatus: 'paid' });
    expect((await asUser<{ paymentStatus: string }>(userToken(4), '/bookings/14')).data.paymentStatus).toBe('paid');

    // reinstate the suspended driver
    await page.goto('/support/users/6');
    await page.getByRole('button', { name: 'Reinstate' }).click();
    const reinstate = page.getByRole('dialog', { name: 'Reinstate this account?' });
    await reinstate.getByLabel(/^Reason/).fill('Reviewed in the e2e test');
    await reinstate.getByRole('button', { name: 'Reinstate' }).click();
    await expect(page.getByText('Rami Odeh is active again.')).toBeVisible();
    expect((await get<{ user: { status: string } }>('/users/6')).user.status).toBe('active');

    // force-cancel ride 4 (two open bookings)
    await page.goto('/support/rides/4');
    await page.getByRole('button', { name: 'Force-cancel this ride' }).click();
    const cancel = page.getByRole('dialog', { name: 'Force-cancel this ride?' });
    await cancel.getByLabel(/^Reason/).fill('Cancelled in the e2e test');
    await cancel.getByRole('button', { name: 'Cancel the ride' }).click();
    await expect(page.getByText('Ride #4 was cancelled. 2 bookings were cancelled.')).toBeVisible();
    expect((await get<{ ride: { status: string } }>('/rides/4')).ride.status).toBe('cancelled');
    await layla.waitFor('RIDE_CANCELLED_BY_SUPPORT'); // the driver and the accepted passenger are told
    await khaled.waitFor('RIDE_CANCELLED_BY_SUPPORT');
    expect((await asUser<{ status: string }>(userToken(4), '/bookings/5')).data.status).toBe('cancelled');
    khaled.close();
    layla.close();
    await expectNoAxeViolations(page);
  });
});
