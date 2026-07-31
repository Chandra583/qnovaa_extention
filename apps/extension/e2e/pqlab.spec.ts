/**
 * PQ Lab e2e (phases.md 1.9.5, ADR-022).
 *
 * Happy path: a real ML-DSA-44 signature is produced and verified in-wallet, beside an ECDSA one
 * over the same digest — ADR-005's bundle, length 2.
 *
 * 🔒 The load-bearing tests are the NEGATIVE ones. PQ Lab sits beside fund-holding screens, and a
 * 2,420-byte signature can never be serialised into an EVM transaction — so a PQ address would be
 * an account that takes deposits it can never spend. These assert that no such address exists
 * anywhere, that running the demo mints no account, and that it persists nothing.
 */
import { expect, test } from '@playwright/test';
import {
  addAuthenticator,
  createWallet,
  launchExtension,
  openOnboarding,
  unlockPopup,
} from './helpers';

/** The claim pinned in PqLabScreen.tsx. Exact match — drift here is a compliance failure. */
const PQ_LAB_CLAIM = 'ML-DSA-44 hybrid signing, verified in-wallet.';

test('pq lab: hybrid bundle of ECDSA + ML-DSA-44, both verified in-wallet', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);

    await unlockPopup(page, extensionId);
    await page.getByTestId('goto-pqlab').click();

    // The standing warning is present BEFORE anything runs.
    await expect(page.getByText('This is a demonstration, not an account.')).toBeVisible();

    await page.getByTestId('pqlab-run').click();

    // ECDSA half — 65 B, verified locally.
    await expect(page.getByTestId('pqlab-scheme-0')).toHaveText('ECDSA');
    await expect(page.getByTestId('pqlab-sigsize-0')).toHaveText('65 B');
    await expect(page.getByTestId('pqlab-verified-0')).toContainText('Verified in-wallet');

    // ML-DSA half — the FIPS-204 sizes, verified locally. This is the whole point.
    await expect(page.getByTestId('pqlab-scheme-1')).toHaveText('ML-DSA-44');
    await expect(page.getByTestId('pqlab-sigsize-1')).toHaveText('2,420 B');
    await expect(page.getByTestId('pqlab-pksize-1')).toHaveText('1,312 B');
    await expect(page.getByTestId('pqlab-verified-1')).toContainText('Verified in-wallet');

    // 🔒 The sanctioned claim, exact. Never "verified on-chain".
    await expect(page.getByTestId('pqlab-claim')).toHaveText(PQ_LAB_CLAIM);
    const body = (await page.locator('body').innerText()).toLowerCase();
    expect(body).not.toContain('on-chain');
    expect(body).not.toContain('quantum-proof');

    // The message names the testnet, and the digest is a 32-byte hash.
    await expect(page.getByTestId('pqlab-message')).toContainText('Testnet (97)');
  } finally {
    await context.close();
  }
});

test('🔒 pq lab exposes NO deposit address, and mints no account', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);

    await unlockPopup(page, extensionId);

    // Snapshot storage BEFORE — the demo must persist nothing.
    const before = await page.evaluate(() => JSON.stringify(localStorage) + document.cookie);

    await page.getByTestId('goto-pqlab').click();
    await page.getByTestId('pqlab-run').click();
    await expect(page.getByTestId('pqlab-verified-1')).toContainText('Verified in-wallet');

    // 🔒 No receive affordance of any kind on this screen.
    expect(await page.locator('svg.qr').count()).toBe(0);
    expect(await page.getByTestId('copy-address').count()).toBe(0);
    expect(await page.getByTestId('goto-receive').count()).toBe(0);

    // 🔒 No 40-hex-char run anywhere in the visible text — i.e. nothing shaped like an address.
    // (Signatures are truncated with an ellipsis, so they cannot produce a false positive.)
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);

    // 🔒 Going back to Receive: still the ECDSA account, unchanged. Running the demo did not
    // create, register, or surface a post-quantum account.
    await page.getByTestId('pqlab-back').click();
    await page.getByTestId('goto-receive').click();
    await expect(page.getByTestId('scheme-badge')).toHaveText('ECDSA');
    await expect(page.getByTestId('receive-address')).toHaveText(address);

    expect(await page.evaluate(() => JSON.stringify(localStorage) + document.cookie)).toBe(before);
  } finally {
    await context.close();
  }
});
