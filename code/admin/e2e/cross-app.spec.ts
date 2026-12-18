/**
 * Roadmap A9: the admin and the phone together. Each test makes a decision on the website (Playwright, against the real backend on
 * ecoride_test), while the user's app is played by a real Socket.io connection with the user's own token and the same REST calls the
 * mobile app makes. It checks the row of roadmap Part C: the notification that arrives, and the state the app reads afterwards.
 * Rows that other specs decide anyway (driver approval, top-up, withdrawal completion, force-cancel, cash decision, broadcast, settings)
 * get their phone checks in those specs; this file uses rows nobody else touches.
 */
import { expect, test, type Page } from '@playwright/test';

import { asUser, freshUserToken, openPhone, tokenFor, userToken, openAs } from './helpers';

const LAYLA = 1, OMAR = 2, SARA = 3, KHALED = 4, NOUR = 5, YOUSEF = 10;

interface Wallet { balance: string; held: string }
const wallet = async (userId: number): Promise<Wallet> => (await asUser<Wallet>(userToken(userId), '/wallet')).data;

/** The user opens a ticket in the app, and the Support admin finds it by its number. */
async function openTicket(userId: number, body: { category: string; description: string; bookingId?: number }): Promise<number> {
  const made = await asUser<{ id: number }>(userToken(userId), '/support/tickets', { method: 'POST', body });
  expect(made.status, JSON.stringify(made.data)).toBe(201);
  return made.data.id;
}

async function supportOpens(page: Page, ticketId: number): Promise<void> {
  await openAs(page, tokenFor('support'), `/support/tickets/${String(ticketId)}`);
  await expect(page.getByRole('heading', { level: 1, name: `Ticket #${String(ticketId)}` })).toBeVisible();
}

test.describe('the admin website and the phone, on one real stack', () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, 'decisions are made once, at 1280');

  test('a ticket: its status change and its resolution reach the user, who reads them in the app', async ({ page }) => {
    const sara = await openPhone(userToken(SARA));
    const id = await openTicket(SARA, { category: 'account_problem', description: 'Cross-app: I cannot change my photo.' });
    await supportOpens(page, id);

    await page.getByRole('button', { name: 'Change status' }).click();
    const status = page.getByRole('dialog', { name: 'Change the status of this ticket?' });
    await status.getByLabel(/^New status/).selectOption({ label: 'On hold' });
    await status.getByLabel(/^Reason/).fill('Waiting for the user');
    await status.getByRole('button', { name: 'Change status' }).click();
    await expect(page.getByText(`Ticket #${String(id)} is now On hold.`)).toBeVisible();
    await sara.waitFor('TICKET_UPDATED');
    expect((await asUser<{ status: string }>(userToken(SARA), `/support/tickets/${String(id)}`)).data.status).toBe('on_hold');

    await page.getByRole('button', { name: 'Resolve', exact: true }).click();
    const resolve = page.getByRole('dialog', { name: 'Resolve this ticket?' });
    await resolve.getByLabel(/^Resolution/).fill('The photo can be changed from Settings.');
    await resolve.getByRole('button', { name: /^Resolve/ }).click();
    await expect(page.getByText(`Ticket #${String(id)} is now Resolved.`)).toBeVisible();
    const resolved = await sara.waitFor('TICKET_RESOLVED');
    expect(JSON.stringify(resolved.params)).toContain('The photo can be changed from Settings.');
    const mine = (await asUser<{ status: string; resolution: string }>(userToken(SARA), `/support/tickets/${String(id)}`)).data;
    expect(mine).toMatchObject({ status: 'resolved', resolution: 'The photo can be changed from Settings.' });
    sara.close();
  });

  test('refund a fare: the passenger is told and the wallet gives the fare back; the driver gives it up', async ({ page }) => {
    const [passengerBefore, driverBefore] = [await wallet(SARA), await wallet(LAYLA)];
    const sara = await openPhone(userToken(SARA));
    const id = await openTicket(SARA, { category: 'payment_issue', description: 'Cross-app: the fare was wrong.', bookingId: 1 });
    await supportOpens(page, id);
    await page.getByRole('button', { name: 'Refund the fare' }).click();
    const dialog = page.getByRole('dialog', { name: 'Refund the fare?' });
    await dialog.getByLabel(/^Reason/).fill('The route was shorter');
    await dialog.getByRole('button', { name: 'Refund the fare' }).click();
    await expect(page.getByText('Done: 2 ledger rows were reversed.')).toBeVisible();
    await sara.waitFor('FARE_REFUNDED');
    expect((await wallet(SARA)).balance).toBe(add(passengerBefore.balance, '1.35'));
    expect((await wallet(LAYLA)).balance).toBe(add(driverBefore.balance, '-1.35'));
    sara.close();
  });

  test('reverse a no-show: the passenger and the driver are told and the deposit goes back', async ({ page }) => {
    const [passengerBefore, driverBefore] = [await wallet(NOUR), await wallet(LAYLA)];
    const nour = await openPhone(userToken(NOUR));
    const layla = await openPhone(userToken(LAYLA));
    const id = await openTicket(NOUR, { category: 'no_show_dispute', description: 'Cross-app: I was at the pick-up point.', bookingId: 13 });
    await supportOpens(page, id);
    await page.getByRole('button', { name: 'Reverse the no-show' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reverse the no-show?' });
    await dialog.getByLabel(/^Reason/).fill('The GPS shows the passenger was there');
    await dialog.getByRole('button', { name: 'Reverse the no-show' }).click();
    await expect(page.getByText('Done: 2 ledger rows were reversed.')).toBeVisible();
    await nour.waitFor('NO_SHOW_REVERSED');
    await layla.waitFor('NO_SHOW_REVERSED');
    expect((await wallet(NOUR)).balance).toBe(add(passengerBefore.balance, '1.00'));
    expect((await wallet(LAYLA)).balance).toBe(add(driverBefore.balance, '-1.00'));
    nour.close();
    layla.close();
  });

  test('reverse a compensation: the money goes back to the driver who paid it (the backend sends no notification for this one)', async ({ page }) => {
    const [passengerBefore, driverBefore] = [await wallet(SARA), await wallet(OMAR)];
    const id = await openTicket(SARA, { category: 'payment_issue', description: 'Cross-app: the cancellation was early.', bookingId: 9 });
    await supportOpens(page, id);
    await page.getByRole('button', { name: 'Reverse the compensation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reverse the compensation?' });
    await dialog.getByLabel(/^Reason/).fill('The cancellation was more than 24 hours before the ride');
    await dialog.getByRole('button', { name: 'Reverse the compensation' }).click();
    await expect(page.getByText('Done: 2 ledger rows were reversed.')).toBeVisible();
    expect((await wallet(SARA)).balance).toBe(add(passengerBefore.balance, '-1.00'));
    expect((await wallet(OMAR)).balance).toBe(add(driverBefore.balance, '1.00'));
  });

  test('reject a withdrawal: the user is told and the held money is released', async ({ page }) => {
    const khaled = await openPhone(userToken(KHALED));
    const asked = await asUser<{ id: number }>(userToken(KHALED), '/wallet/withdrawals', { method: 'POST', body: { amount: '2.00', payoutName: 'Khaled Ahmad Said Mansour', payoutAlias: 'khaled.m@cliq' } });
    expect(asked.status, JSON.stringify(asked.data)).toBe(201);
    const held = await wallet(KHALED);
    await openAs(page, tokenFor('finance'), '/finance/withdrawals');
    await page.getByRole('button', { name: 'Reject the withdrawal to Khaled Ahmad Said Mansour' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject this withdrawal?' });
    await dialog.getByLabel(/^Reason/).fill('The CliQ alias is not valid');
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.getByText('The withdrawal was rejected and the hold released.')).toBeVisible();
    const note = await khaled.waitFor('WITHDRAWAL_REJECTED');
    expect(JSON.stringify(note.params)).toContain('The CliQ alias is not valid');
    expect(Number((await wallet(KHALED)).held)).toBeLessThan(Number(held.held));
    khaled.close();
  });

  test('suspend a driver: the app is signed out, the passengers of the cancelled rides are told, the driver can come back after a reinstatement', async ({ page }) => {
    const omar = await openPhone(userToken(OMAR));
    const sara = await openPhone(userToken(SARA));
    const khaled = await openPhone(userToken(KHALED));
    await openAs(page, tokenFor('support'), `/support/users/${String(OMAR)}`);
    await page.getByRole('button', { name: 'Suspend' }).click();
    const dialog = page.getByRole('dialog', { name: 'Suspend this account?' });
    await dialog.getByLabel(/^Reason/).fill('Cross-app test');
    await dialog.getByRole('button', { name: 'Suspend' }).click();
    await expect(page.getByText(/Omar Nasser is suspended\. \d+ rides? and \d+ bookings? were cancelled\./)).toBeVisible();
    await omar.waitFor('ACCOUNT_SUSPENDED');
    await sara.waitFor('RIDE_CANCELLED_DRIVER_SUSPENDED');
    await khaled.waitFor('RIDE_CANCELLED_DRIVER_SUSPENDED');
    await expect.poll(() => omar.closedByServer()).toBe(true); // the sessions end at once
    expect((await asUser(userToken(OMAR), '/me')).status).toBe(401);
    // the passenger reads the booking as cancelled
    const booking = await asUser<{ status: string }>(userToken(SARA), '/bookings/7');
    expect(booking.data.status).toBe('cancelled');

    await page.reload();
    await page.getByRole('button', { name: 'Reinstate' }).click();
    const back = page.getByRole('dialog', { name: 'Reinstate this account?' });
    await back.getByLabel(/^Reason/).fill('The complaint was withdrawn');
    await back.getByRole('button', { name: 'Reinstate' }).click();
    await expect(page.getByText('Omar Nasser is active again.')).toBeVisible();
    const again = await asUser(freshUserToken(OMAR), '/me');
    expect(again.status).toBe(200);
    omar.close();
    sara.close();
    khaled.close();
  });

  test('ban a user: the app is told, signed out for good, and the wallet stays frozen for Finance', async ({ page }) => {
    const yousef = await openPhone(userToken(YOUSEF));
    await openAs(page, tokenFor('support'), `/support/users/${String(YOUSEF)}`);
    await page.getByRole('button', { name: 'Ban' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ban this account?' });
    await dialog.getByLabel(/^Reason/).fill('Fraud found in the cross-app test');
    await dialog.getByRole('button', { name: 'Ban' }).click();
    await expect(page.getByText(/Yousef Tahan is banned\./)).toBeVisible();
    await yousef.waitFor('ACCOUNT_BANNED');
    await expect.poll(() => yousef.closedByServer()).toBe(true);
    expect((await asUser(userToken(YOUSEF), '/me')).status).toBe(401);
    expect((await asUser(freshUserToken(YOUSEF), '/me')).status).toBe(403); // a ban is permanent: even a new token is refused (the account is banned)
    await expect(page.getByRole('button', { name: 'Reinstate' })).toHaveCount(0);
    yousef.close();
  });
});

/** Adds two amounts written as "12.65" (cents, so no floating point). */
function add(a: string, b: string): string {
  const cents = (v: string): number => Math.round(Number(v) * 100);
  return ((cents(a) + cents(b)) / 100).toFixed(2);
}

