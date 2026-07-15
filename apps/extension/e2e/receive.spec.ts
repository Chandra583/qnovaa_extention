/**
 * Receive screen e2e (phases.md 1.5.2).
 * Create a wallet in the tab → unlock in the popup → open Receive → the address renders as a
 * scannable QR, the scheme badge reads ECDSA, and copy works.
 */
import { expect, test } from '@playwright/test';
import {
  addAuthenticator,
  createWallet,
  gotoPopup,
  launchExtension,
  openOnboarding,
  unlockPopup,
} from './helpers';

test('receive: QR + address + ECDSA scheme badge, and copy works', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false); // passphrase-only keeps the unlock deterministic
    await page.reload();
    const address = await createWallet(page);

    await unlockPopup(page, extensionId);
    await page.getByTestId('goto-receive').click();

    // The address is shown, and it is the SAME one the wallet screen showed.
    await expect(page.getByTestId('receive-address')).toHaveText(address);

    // 🔒 A real, rendered QR — <rect> cells inside an <svg role="img">, not an empty box.
    const qr = page.locator('svg.qr');
    await expect(qr).toBeVisible();
    expect(await qr.locator('rect').count()).toBeGreaterThan(20);

    // Descriptor-aware badge: ECDSA today (scheme 0x00).
    await expect(page.getByTestId('scheme-badge')).toHaveText('ECDSA');

    // Copy — an address is PUBLIC, so this is offered (the mnemonic's clipboard ban stands).
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByTestId('copy-address').click();
    await expect(page.getByTestId('copy-address')).toContainText('Copied');
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toBe(address);

    await page.getByTestId('receive-back').click();
    await expect(page.getByTestId('goto-receive')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('🔒 receive is unreachable until the wallet is backed up (FR-1.2)', async () => {
  // Belt-and-braces with the persist-after-quiz flow: the Receive entry only exists on a
  // backed-up wallet. A raw popup with no vault has no receive path at all.
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await gotoPopup(page, extensionId);
    // No vault → the popup shows the onboarding hand-off, never a Receive button.
    await expect(page.getByTestId('goto-onboarding')).toBeVisible();
    await expect(page.getByTestId('goto-receive')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
