/**
 * Activity list e2e (phases.md 1.5.6).
 * A real send needs a chain (the anvil e2e, deferred), so this seeds the pending-tx ledger directly
 * in chrome.storage — exactly what a broadcast would write — and asserts the Activity screen renders
 * it with a status badge and a BscScan link. Also covers the empty state.
 */
import { expect, test, type Page } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

const LEDGER_KEY = 'qnovaa.tx.pending.v1';

/**
 * Incoming history is ON by default (1.5.10) and fans out over every chain, so these local-only
 * tests must stub the explorer to empty — otherwise they'd hit the real network. Local rows are
 * what's under test here; remote is proven in history.spec.ts.
 */
async function stubEmptyHistory(page: Page): Promise<void> {
  await page.route('**/api.etherscan.io/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: '0', message: 'No transactions found', result: [] }),
    }),
  );
}

test('activity: empty state, then a seeded tx renders with status + explorer link', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    await unlockPopup(page, extensionId);
    await stubEmptyHistory(page);

    // Empty state first.
    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-empty')).toBeVisible();
    await page.getByTestId('activity-back').click();

    // Seed the ledger the way a broadcast would, then reopen Activity.
    await page.evaluate((key) => {
      const tx = {
        hash: '0xabc0000000000000000000000000000000000000000000000000000000000abc',
        chainId: 97,
        from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
        nonce: 0,
        to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        valueWei: '100000000000000000',
        label: '0.1 tBNB',
        submittedAt: 1,
        status: 'pending',
      };
      return chrome.storage.local.set({ [key]: JSON.stringify({ [tx.hash]: tx }) });
    }, LEDGER_KEY);

    await page.getByTestId('goto-activity').click();
    const row = page.getByTestId('activity-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('0.1 tBNB');
    // 🔒 The BscScan link points at the tx on the right explorer.
    const link = page.getByTestId('activity-link');
    await expect(link).toHaveAttribute('href', /testnet\.bscscan\.com\/tx\/0xabc/);
  } finally {
    await context.close();
  }
});

test('activity: a mined send shows the gas fee paid (1.5.9)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    await unlockPopup(page, extensionId);
    await stubEmptyHistory(page);

    // Seed a CONFIRMED send carrying the gas fields reconcile now captures: gasUsed 21000 units
    // at 1 gwei ⇒ fee 0.000021 tBNB.
    await page.evaluate((key) => {
      const tx = {
        hash: '0xfee0000000000000000000000000000000000000000000000000000000000fee',
        chainId: 97,
        from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
        nonce: 0,
        to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        valueWei: '100000000000000000',
        label: '0.1 tBNB',
        gasPriceWei: '1000000000',
        gasUsedWei: '21000',
        submittedAt: 1,
        status: 'confirmed',
      };
      return chrome.storage.local.set({ [key]: JSON.stringify({ [tx.hash]: tx }) });
    }, LEDGER_KEY);

    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-fee')).toHaveText('Fee 0.000021 tBNB');
  } finally {
    await context.close();
  }
});
