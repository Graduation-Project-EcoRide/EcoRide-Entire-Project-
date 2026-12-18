import { expect, test, type Page } from '@playwright/test';
import { apiCounts, asUser, expectNoAxeViolations, openAs, openPhone, submitTopup, tokenFor, userToken, writeSeedDocumentFiles } from './helpers';
import { API_URL } from './config';

const row = (page: Page, text: string | RegExp) => page.getByRole('row').filter({ hasText: text });

test.beforeAll(() => {
  writeSeedDocumentFiles();
});

async function ledger(query: string): Promise<{ id: number; type: string; status: string; amount: string; reversesId: number | null }[]> {
  const response = await fetch(`${API_URL}/api/v1/admin/finance/transactions?${query}`, { headers: { Authorization: `Bearer ${tokenFor('finance')}` } });
  return ((await response.json()) as { data: { id: number; type: string; status: string; amount: string; reversesId: number | null }[] }).data;
}

test.describe('Finance, with the real backend', () => {
  test('top-ups: the queue is the server’s, the overdue one says so in words, and the proof is a real file', async ({ page }) => {
    const { pendingTopups, overdueTopups } = await apiCounts('finance');
    await openAs(page, tokenFor('finance'), '/finance/topups');
    const table = page.getByRole('table', { name: 'Top-ups waiting' });
    await expect(table).toBeVisible();
    await expect(table.getByRole('row')).toHaveCount(pendingTopups + 1);
    await expect(table.getByText('Overdue')).toHaveCount(overdueTopups);
    await expect(row(page, 'CQ-100009')).toContainText('10.00 JOD');
    await expectNoAxeViolations(page);

    await page.getByRole('button', { name: 'View the proof of CQ-100009' }).click();
    const dialog = page.getByRole('dialog', { name: 'Proof of CQ-100009' });
    const image = dialog.getByRole('img', { name: /uploaded file/ });
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).toMatch(/^blob:/);
    await expectNoAxeViolations(page);
    await dialog.getByRole('button', { name: 'Close' }).click();
  });

  test('top-ups: both dialogs pass axe', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/finance/topups');
    await page.getByRole('button', { name: 'Approve CQ-100009' }).click();
    await expect(page.getByRole('dialog', { name: 'Approve this top-up?' })).toContainText('10.00 JOD is added to the wallet of Khaled Mansour');
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Reject CQ-100009' }).click();
    await expect(page.getByRole('dialog', { name: 'Reject this top-up?' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('withdrawals: the payout name and alias are shown', async ({ page }) => {
    const { pendingWithdrawals } = await apiCounts('finance');
    await openAs(page, tokenFor('finance'), '/finance/withdrawals');
    const table = page.getByRole('table', { name: 'Withdrawals waiting' });
    await expect(table.getByRole('row')).toHaveCount(pendingWithdrawals + 1);
    await expect(row(page, 'Sara Khalil')).toContainText('sara.k@cliq');
    await expectNoAxeViolations(page);
  });

  test('transactions: filters narrow the ledger, and the dialogs pass axe', async ({ page }) => {
    await openAs(page, tokenFor('finance'), '/finance/transactions');
    await expect(page.getByRole('table', { name: 'Ledger rows' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByLabel('Type').selectOption({ label: 'Top-up' });
    await page.getByRole('button', { name: 'Show' }).click();
    const rows = page.getByRole('table', { name: 'Ledger rows' }).getByRole('row');
    await expect(rows.nth(1)).toContainText('Top-up');
    const cells = await page.getByRole('table', { name: 'Ledger rows' }).getByRole('row').allTextContents();
    expect(cells.slice(1).every((text) => text.includes('Top-up'))).toBe(true);
    await page.getByRole('button', { name: 'Pay out a banned user' }).click();
    await expect(page.getByRole('dialog', { name: 'Pay out a banned user’s balance' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('the Verification admin cannot open the Finance pages', async ({ page }) => {
    await openAs(page, tokenFor('verification'), '/finance/topups');
    await expect(page.getByRole('heading', { level: 1, name: 'No access' })).toBeVisible();
  });

  test('approve a top-up, reject a new one, complete the withdrawal, then reverse the approved top-up', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'decisions are made once, at 1280');
    const before = await apiCounts('finance');
    const khaled = await openPhone(userToken(4)); // the passengers' apps
    const sara = await openPhone(userToken(3));
    const khaledBefore = (await asUser<{ balance: string }>(userToken(4), '/wallet')).data.balance;

    // approve the seed's overdue top-up
    await openAs(page, tokenFor('finance'), '/finance/topups');
    await page.getByRole('button', { name: 'Approve CQ-100009' }).click();
    await page.getByRole('dialog', { name: 'Approve this top-up?' }).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(/Approved 10\.00 JOD for user #4\./)).toBeVisible();
    await expect(row(page, 'CQ-100009')).toHaveCount(0);
    expect((await apiCounts('finance')).pendingTopups).toBe(before.pendingTopups - 1);
    const approved = (await ledger('userId=4&type=topup&status=completed'))[0];
    expect(approved?.amount).toBe('10.00');
    await khaled.waitFor('TOPUP_APPROVED'); // the passenger is told, and the wallet the app reads has the money
    expect(Number((await asUser<{ balance: string }>(userToken(4), '/wallet')).data.balance)).toBeCloseTo(Number(khaledBefore) + 10, 2);

    // a top-up the passenger submits now arrives live; reject it with a reason
    const reference = await submitTopup('3.00');
    await expect(row(page, reference)).toBeVisible();
    await page.getByRole('button', { name: `Reject ${reference}` }).click();
    const rejectDialog = page.getByRole('dialog', { name: 'Reject this top-up?' });
    await expect(rejectDialog.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled();
    await rejectDialog.getByLabel(/^Reason/).selectOption({ label: 'The proof is unclear' });
    await rejectDialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.getByText(/Rejected the top-up of 3\.00 JOD from Sara Khalil\./)).toBeVisible();
    expect((await ledger('userId=3&type=topup&status=rejected')).some((t) => t.amount === '3.00')).toBe(true);
    const rejectedNote = await sara.waitFor('TOPUP_REJECTED');
    expect(JSON.stringify(rejectedNote.params)).toContain('PROOF_UNCLEAR'); // with the reason

    // complete the withdrawal after "sending the money"
    await page.goto('/finance/withdrawals');
    await page.getByRole('button', { name: 'Complete the withdrawal to Sara Khalil' }).click();
    const completeDialog = page.getByRole('dialog', { name: 'Mark this withdrawal as completed?' });
    await expect(completeDialog).toContainText('4.00 JOD was sent by CliQ to Sara Khalil (sara.k@cliq)');
    await completeDialog.getByRole('button', { name: 'The transfer was made' }).click();
    await expect(page.getByText('Completed: 4.00 JOD paid out.')).toBeVisible();
    expect((await apiCounts('finance')).pendingWithdrawals).toBe(before.pendingWithdrawals - 1);
    await sara.waitFor('WITHDRAWAL_COMPLETED');

    // reverse the approved top-up: a new row, the original stays
    await page.goto('/finance/transactions');
    await page.getByLabel('User number').fill('4');
    await page.getByLabel('Type').selectOption({ label: 'Top-up' });
    await page.getByRole('button', { name: 'Show' }).click();
    await page.getByRole('button', { name: `Reverse transaction ${approved?.id}` }).click();
    const reverseDialog = page.getByRole('dialog', { name: 'Reverse this transaction?' });
    await reverseDialog.getByRole('button', { name: 'Reverse', exact: true }).click();
    await expect(reverseDialog.getByText('A reason is required.')).toBeVisible();
    await reverseDialog.getByLabel(/^Reason/).fill('Reversed in the e2e test');
    await reverseDialog.getByRole('button', { name: 'Reverse', exact: true }).click();
    await expect(page.getByText(/Reversed\. The new row is no\. \d+\./)).toBeVisible();
    const after = await ledger('userId=4');
    expect(after.some((t) => t.type === 'reversal' && t.reversesId === approved?.id && t.amount === '-10.00')).toBe(true);
    expect(after.some((t) => t.id === approved?.id)).toBe(true); // the original is still there
    // the wallet the app reads is back where it was (a reversal sends no notification, the app reads the balance when it opens the wallet)
    expect(Number((await asUser<{ balance: string }>(userToken(4), '/wallet')).data.balance)).toBeCloseTo(Number(khaledBefore), 2);
    khaled.close();
    sara.close();
    await expectNoAxeViolations(page);
  });
});
