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
    const address = await createWallet(page);
    await unlockPopup(page, extensionId);
    await stubEmptyHistory(page);

    // Empty state first.
    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-empty')).toBeVisible();
    await page.getByTestId('activity-back').click();

    // Seed the ledger the way a broadcast would, then reopen Activity.
    // 🔒 `from` MUST be this wallet's own address. It used to be a hardcoded stranger's, and the
    // assertion below passed only because the ledger was unfiltered — the very bug being fixed.
    await page.evaluate(({ key, from }) => {
      const tx = {
        hash: '0xabc0000000000000000000000000000000000000000000000000000000000abc',
        chainId: 97,
        from,
        nonce: 0,
        to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        valueWei: '100000000000000000',
        label: '0.1 tBNB',
        submittedAt: 1,
        status: 'pending',
      };
      return chrome.storage.local.set({ [key]: JSON.stringify({ [tx.hash]: tx }) });
    }, { key: LEDGER_KEY, from: address });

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
    const address = await createWallet(page);
    await unlockPopup(page, extensionId);
    await stubEmptyHistory(page);

    // Seed a CONFIRMED send carrying the gas fields reconcile now captures: gasUsed 21000 units
    // at 1 gwei ⇒ fee 0.000021 tBNB.
    await page.evaluate(({ key, from }) => {
      const tx = {
        hash: '0xfee0000000000000000000000000000000000000000000000000000000000fee',
        chainId: 97,
        from,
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
    }, { key: LEDGER_KEY, from: address });

    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    await expect(page.getByTestId('activity-fee')).toHaveText('Fee 0.000021 tBNB');
  } finally {
    await context.close();
  }
});

/**
 * 🔒 THE REPORTED BUG (founder, 2026-07-28): a freshly created wallet showed the PREVIOUS account's
 * sends as its own outgoing money. The ledger is one device-wide storage key and nothing filtered
 * it by account, so `deriveDirection` — which falls through to 'out' when neither party matches —
 * rendered a stranger's transaction as "−0.006 BNB" from this wallet.
 *
 * The unit tests pin the filter; this pins the WIRING, which is where the bug actually lived:
 * ActivityScreen has to pass the viewing address down to the ledger, and nothing but an end-to-end
 * assertion proves it still does.
 */
test('🔒 activity NEVER shows another account\'s sends (ledger is per-account)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);
    await unlockPopup(page, extensionId);
    await stubEmptyHistory(page);

    // One send from THIS wallet, two from an account this device no longer holds — exactly the
    // state a wipe-and-recreate leaves behind.
    await page.evaluate(
      ({ key, mine }) => {
        const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
        const row = (hash: string, from: string, nonce: number, label: string) => ({
          hash,
          chainId: 97,
          from,
          nonce,
          to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
          valueWei: '100000000000000000',
          label,
          submittedAt: nonce,
          status: 'confirmed',
        });
        const ledger = {
          '0xmine': row('0xmine', mine, 3, '0.1 tBNB'),
          '0xtheirs1': row('0xtheirs1', OTHER, 1, '9.9 tBNB'),
          '0xtheirs2': row('0xtheirs2', OTHER, 2, '8.8 tBNB'),
        };
        return chrome.storage.local.set({ [key]: JSON.stringify(ledger) });
      },
      { key: LEDGER_KEY, mine: address },
    );

    await page.getByTestId('goto-activity').click();

    const rows = page.getByTestId('activity-row');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('0.1 tBNB');
    // The two foreign amounts must appear NOWHERE on the screen.
    await expect(page.locator('body')).not.toContainText('9.9 tBNB');
    await expect(page.locator('body')).not.toContainText('8.8 tBNB');
  } finally {
    await context.close();
  }
});
