/**
 * Send flow e2e (phases.md 1.5.3) — the LOCAL parts (no chain).
 * Reachability, EIP-55 recipient validation, and the gate that a send is only reachable when
 * unlocked + backed up. The full build→simulate→sign→broadcast path is proven by unit tests
 * (stubbed RPC) now, and by the anvil e2e once Foundry is installed.
 */
import { expect, test } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

test('send: reachable when unlocked, and validates the recipient (EIP-55)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    await unlockPopup(page, extensionId);

    await page.getByTestId('goto-send').click();
    await expect(page.getByTestId('send-to')).toBeVisible();

    // 🔒 A malformed / bad-checksum address is flagged, and Review stays disabled.
    await page.getByTestId('send-to').fill('0xnot-an-address');
    await page.getByTestId('send-amount').fill('0.1');
    await expect(page.getByTestId('bad-recipient')).toBeVisible();
    await expect(page.getByTestId('send-review')).toBeDisabled();

    // A valid checksummed address clears the error and enables Review.
    await page.getByTestId('send-to').fill('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
    await expect(page.getByTestId('bad-recipient')).toHaveCount(0);
    await expect(page.getByTestId('send-review')).toBeEnabled();

    await page.getByTestId('send-back').click();
    await expect(page.getByTestId('goto-send')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('send: asset selector shows native + the custom-token entry (testnet has no curated list)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    await unlockPopup(page, extensionId);
    await page.getByTestId('goto-send').click();

    // Default asset is native tBNB; 🔒 testnet (97) ships NO curated tokens (none invented).
    await expect(page.getByTestId('asset-native')).toHaveText('tBNB');
    await expect(page.getByTestId('asset-USDT')).toHaveCount(0);

    // The custom-token add flow opens and validates the contract address.
    await page.getByTestId('asset-add').click();
    await expect(page.getByTestId('custom-token')).toBeVisible();
    await page.getByTestId('custom-token').fill('0xnot-a-contract');
    await page.getByTestId('custom-token-add').click();
    await expect(page.getByTestId('notice')).toContainText(/token|address/i);
  } finally {
    await context.close();
  }
});
