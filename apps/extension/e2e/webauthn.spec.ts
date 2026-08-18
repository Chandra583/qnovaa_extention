/**
 * WebAuthn passkey auth e2e (phases.md 1.3 DONE criteria, automated).
 *
 * The 1.3 DONE matrix is "(a) PRF-capable, (b) PRF-absent → fallback". Chrome's CDP virtual
 * authenticator has a `hasPrf` flag, so BOTH branches run in CI instead of relying on a human
 * tapping Touch ID. The manual matrix on real hardware is still run separately — a virtual
 * authenticator proves the crypto and the wiring, not the OS UX.
 */
import { expect, test } from '@playwright/test';
import {
  META_KEY,
  PASSKEY_KEY,
  VAULT_KEY,
  addAuthenticator,
  createWallet,
  gotoPopup,
  launchExtension,
  openOnboarding,
  storageDump,
} from './helpers';

interface Wrap {
  kind: string;
  credentialId?: string;
  prfSalt?: string;
}

async function wraps(page: import('@playwright/test').Page): Promise<Wrap[]> {
  const dump = await storageDump(page);
  return (JSON.parse(dump[VAULT_KEY] as string) as { wraps: Wrap[] }).wraps;
}

test('PRF-capable: the passkey alone unlocks the vault — no passphrase typed', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    const address = await createWallet(page);

    // 🔒 phases.md 1.3 DONE: "wrapped-key envelopes verified in storage".
    const w = await wraps(page);
    expect(w.map((x) => x.kind).sort()).toEqual(['pass', 'prf']);
    const prf = w.find((x) => x.kind === 'prf');
    expect(prf?.credentialId).toBeTruthy();
    expect(prf?.prfSalt).toBeTruthy();

    // Open the POPUP: the vault MUST be locked (the 1.1 free-unlock stand-in is gone).
    await gotoPopup(page, extensionId);
    await expect(page.getByTestId('lockstate')).toHaveText('Locked');

    await page.getByTestId('unlock-passkey').click();
    await expect(page.getByTestId('address')).toHaveText(address, { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('PRF-absent: no prf wrap is written, and the passphrase unlocks the same vault', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();

    const address = await createWallet(page);

    // 🔒 No PRF → only the passphrase wrap, which is ALWAYS present.
    expect((await wraps(page)).map((x) => x.kind)).toEqual(['pass']);

    await gotoPopup(page, extensionId);
    await expect(page.getByTestId('lockstate')).toHaveText('Locked');
    await expect(page.getByTestId('unlock-passkey')).toHaveCount(0);

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(address, { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('user-cancels the passkey prompt → error, vault stays LOCKED, passphrase still works', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    const { cdp, authenticatorId } = await addAuthenticator(page, true);
    await page.reload();

    const address = await createWallet(page);
    await gotoPopup(page, extensionId);

    // Simulate dismissing Touch ID: user verification stops succeeding.
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await page.getByTestId('unlock-passkey').click();
    // Case-insensitive: the assertion is about the user being TOLD the passkey failed, not about
    // the exact sentence casing — pinning the casing makes this a copy test, not a security one.
    await expect(page.getByTestId('notice')).toContainText(/passkey/i);
    // 🔒 A failed passkey must NOT unlock anything.
    await expect(page.getByTestId('lockstate')).toHaveText('Locked');

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(address, { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('authenticator destroyed after enrolment → the passphrase still opens the SAME vault', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    const { cdp, authenticatorId } = await addAuthenticator(page, true);
    await page.reload();

    const address = await createWallet(page);

    // The authenticator is gone (lost device, revoked key…). The prf wrap is now dead weight,
    // but the wrap SET is intact — so the passphrase must still work. This is the test that
    // proves the passphrase wrap is a genuine recovery path, not decoration.
    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    await gotoPopup(page, extensionId);

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(address, { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

/** Every field name in a parsed JSON tree, recursively. */
function fieldNames(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) fieldNames(item, into);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      fieldNames(child, into);
    }
  }
  return into;
}

test('🔒 storage holds ciphertext + public metadata only — no PRF output, KEK, or seed', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();
    await createWallet(page);

    const dump = await storageDump(page);
    expect(Object.keys(dump).sort()).toEqual([PASSKEY_KEY, META_KEY, VAULT_KEY].sort());

    // 🔒 Assert the SHAPE, not raw substrings. A substring scan over base64 is worthless here:
    // random ciphertext will eventually contain "kek" or "seed" by chance (it did), which makes
    // the test flaky — and a security test that fails at random is one people learn to ignore.
    // The real invariant is that no secret-shaped FIELD exists, so check the field names.
    const names = new Set<string>();
    for (const value of Object.values(dump)) {
      fieldNames(JSON.parse(value as string), names);
    }

    // The complete, exhaustive list of what is allowed at rest. Anything new must be justified.
    expect([...names].sort()).toEqual(
      [
        'aad',
        'alg',
        'credentialId',
        'ct',
        'descriptorSet',
        'iterations',
        'iv',
        'kdf',
        'kind',
        'memorySize',
        'parallelism',
        'prfSalt',
        'prfSupported',
        'salt',
        'v',
        'wrappedKey',
        'wraps',
        'backupVerified',
        // 🔒 ADDED 2026-08-18 (ADR-027, 1.10.1) after deliberate review, which is what this list
        // exists to force. `netEra` is the literal string 'v2' stamped by `commit()` to record
        // which default-network regime the wallet was set up under. It is a build-constant marker:
        // not key material, not derived from the seed, not user-supplied, and identical across
        // every wallet this build creates — so it distinguishes no user from any other.
        'netEra',
      ].sort(),
    );

    // …and belt-and-braces: no secret-shaped field name slipped in under any casing.
    for (const banned of ['mnemonic', 'phrase', 'seed', 'privatekey', 'kek', 'prf', 'entropy']) {
      for (const name of names) {
        expect(name.toLowerCase()).not.toBe(banned);
      }
    }
  } finally {
    await context.close();
  }
});
