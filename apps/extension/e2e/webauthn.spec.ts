/**
 * WebAuthn passkey auth e2e (phases.md 1.3 DONE criteria, automated).
 *
 * The 1.3 DONE matrix is "(a) PRF-capable, (b) PRF-absent → fallback". Chrome's CDP
 * virtual authenticator has a `hasPrf` flag, so BOTH branches run in CI instead of relying
 * on a human tapping Touch ID. The manual matrix on real hardware is still run separately —
 * a virtual authenticator proves the crypto and the wiring, not the OS UX.
 */
import { chromium, expect, test, type CDPSession, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const VAULT_KEY = 'qnovaa.vault.envelope.v1';

async function launchExtension(): Promise<{ context: Awaited<ReturnType<typeof chromium.launchPersistentContext>>; extensionId: string }> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return { context, extensionId: new URL(worker.url()).host };
}

/** Installs a virtual platform authenticator, with or without PRF support. */
async function addAuthenticator(
  page: Page,
  hasPrf: boolean,
): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal', // platform authenticator (Touch ID-shaped)
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}

/** Reads the persisted envelope out of chrome.storage.local from the popup page. */
async function readEnvelope(page: Page): Promise<{ wraps: { kind: string; credentialId?: string; prfSalt?: string }[] }> {
  return page.evaluate(async (key) => {
    const all = await chrome.storage.local.get(key);
    return JSON.parse(all[key] as string) as { wraps: { kind: string }[] };
  }, VAULT_KEY);
}

test('PRF-capable authenticator: passkey enrols, then unlocks the vault without a passphrase', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    await addAuthenticator(page, true);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.getByTestId('roundtrip')).toHaveText('worker round-trip OK');

    // Create: passkey registration + PRF enrolment happen before the vault is sealed.
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const address = page.getByTestId('address');
    await expect(address).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 20_000 });
    const created = await address.textContent();
    await expect(page.getByTestId('notice')).toHaveText('wallet created — passkey enrolled');

    // 🔒 phases.md 1.3 DONE: "wrapped-key envelopes verified in storage".
    const envelope = await readEnvelope(page);
    expect(envelope.wraps.map((w) => w.kind).sort()).toEqual(['pass', 'prf']);
    const prfWrap = envelope.wraps.find((w) => w.kind === 'prf');
    expect(prfWrap?.credentialId).toBeTruthy();
    expect(prfWrap?.prfSalt).toBeTruthy();

    // Reopen the popup: the vault MUST be locked (the 1.1 stand-in is gone).
    await page.reload();
    await expect(page.getByTestId('lockstate')).toHaveText('vault: locked');

    // Unlock with the passkey ALONE — no passphrase typed.
    await page.getByTestId('unlock-passkey').click();
    await expect(page.getByTestId('address')).toHaveText(created ?? '', { timeout: 20_000 });
    await expect(page.getByTestId('notice')).toHaveText('unlocked with passkey');
  } finally {
    await context.close();
  }
});

test('PRF-absent authenticator: falls back to the passphrase, same address', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    await addAuthenticator(page, false);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.getByTestId('roundtrip')).toHaveText('worker round-trip OK');

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const address = page.getByTestId('address');
    await expect(address).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 20_000 });
    const created = await address.textContent();

    // 🔒 No PRF → NO prf wrap. The passphrase wrap is the only one, and it is always there.
    const envelope = await readEnvelope(page);
    expect(envelope.wraps.map((w) => w.kind)).toEqual(['pass']);

    await page.reload();
    await expect(page.getByTestId('lockstate')).toHaveText('vault: locked');
    // There is no passkey-unlock button on this branch — the fallback is the only path.
    await expect(page.getByTestId('unlock-passkey')).toHaveCount(0);

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(created ?? '', { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('user-cancels the passkey prompt → clear error, passphrase still unlocks (1.3.4.2)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    const { cdp, authenticatorId } = await addAuthenticator(page, true);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const created = await page.getByTestId('address').textContent({ timeout: 20_000 });

    await page.reload();
    await expect(page.getByTestId('lockstate')).toHaveText('vault: locked');

    // Simulate the user dismissing Touch ID: user verification stops succeeding.
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await page.getByTestId('unlock-passkey').click();
    await expect(page.getByTestId('notice')).toHaveText(/passkey cancelled|passkey failed/);
    // 🔒 A failed passkey must NOT unlock the vault.
    await expect(page.getByTestId('lockstate')).toHaveText('vault: locked');

    // The passphrase is still a real recovery path.
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(created ?? '', { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('authenticator removed after enrolment → passphrase still opens the SAME vault', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    const { cdp, authenticatorId } = await addAuthenticator(page, true);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const created = await page.getByTestId('address').textContent({ timeout: 20_000 });

    // The authenticator is gone (lost laptop's Touch ID, revoked key, …). The prf wrap is
    // now dead weight — but the wrap SET is intact, so the passphrase must still work.
    // This is the test that proves the pass wrap is a genuine recovery path, not decoration.
    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
    await page.reload();
    await expect(page.getByTestId('lockstate')).toHaveText('vault: locked');

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('address')).toHaveText(created ?? '', { timeout: 20_000 });
    await expect(page.getByTestId('notice')).toHaveText('unlocked with passphrase');
  } finally {
    await context.close();
  }
});

test('🔒 storage holds ciphertext + public metadata only — no PRF output, KEK, or seed', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await context.newPage();
    await addAuthenticator(page, true);
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 20_000 });

    const dump = await page.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));

    // Only the two expected keys exist.
    const keys = Object.keys(JSON.parse(dump) as Record<string, unknown>).sort();
    expect(keys).toEqual(['qnovaa.auth.credential.v1', 'qnovaa.vault.envelope.v1']);

    // 🔒 No BIP-39 mnemonic leaked: no run of lowercase words where 12 in a row are wordlist-shaped.
    expect(dump).not.toMatch(/\b(?:[a-z]{3,8} ){11}[a-z]{3,8}\b/);
    // 🔒 No field named like a secret ever reaches storage.
    for (const banned of ['mnemonic', 'phrase', 'seed', 'privateKey', 'kek', 'prfOutput', 'entropy']) {
      expect(dump.toLowerCase()).not.toContain(banned.toLowerCase());
    }
  } finally {
    await context.close();
  }
});
