/** Shared e2e plumbing: load the built extension, install a virtual authenticator, drive onboarding. */
import { chromium, expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

export const VAULT_KEY = 'qnovaa.vault.envelope.v1';
export const META_KEY = 'qnovaa.vault.meta.v1';
export const PASSKEY_KEY = 'qnovaa.auth.credential.v1';

/** The well-known BIP-39 test vector (rules.md: never a real-looking fresh mnemonic). */
export const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
export const TEST_ADDRESS_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

export async function launchExtension(): Promise<{ context: BrowserContext; extensionId: string }> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return { context, extensionId: new URL(worker.url()).host };
}

/** Installs a virtual platform authenticator, with or without PRF support. */
export async function addAuthenticator(
  page: Page,
  hasPrf: boolean,
): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}

export async function openPopup(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  return page;
}

/**
 * The full-tab onboarding page (opened by the SW on install in the real product).
 * Onboarding moved out of the popup because a stray click there closed it, killed the worker, and
 * destroyed an un-persisted wallet mid-flow. The e2e follows the user, so it drives the tab.
 */
export async function openOnboarding(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`chrome-extension://${extensionId}/onboarding.html`);
  // WebAuthn REFUSES on an unfocused page ("the page does not have focus"). A real user clicking
  // Create has focus by definition; a Playwright-opened tab does not necessarily. Not a product
  // bug — but without this, every passkey test fails for a reason that has nothing to do with us.
  await page.bringToFront();
  return page;
}

/**
 * Navigates an EXISTING page to the popup.
 * Deliberately the same page object: a virtual authenticator is bound to its CDP session, which
 * is bound to the target. Opening a second page would lose the passkey we just enrolled.
 */
export async function gotoPopup(page: Page, extensionId: string): Promise<void> {
  await page.setViewportSize({ width: 380, height: 600 });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront(); // WebAuthn needs focus — see openOnboarding
}

/**
 * Onboarding finishes in the TAB; the wallet screen lives in the POPUP. This walks the real user
 * path between them: open the popup (locked, always), unlock, land on the wallet.
 */
export async function unlockPopup(
  page: Page,
  extensionId: string,
  passphrase = 'e2e-pass-123',
): Promise<void> {
  await gotoPopup(page, extensionId);
  await expect(page.getByTestId('lockstate')).toHaveText('Locked'); // 🔒 always locked on open
  await page.getByTestId('passphrase').fill(passphrase);
  await page.getByTestId('unlock-passphrase').click();
  await page.getByTestId('address').waitFor({ timeout: 20_000 });
}

/** Reads the words off the "write these down" screen — 24 for a new wallet since 1.10.4. */
export async function readMnemonic(page: Page): Promise<string[]> {
  await page.getByTestId('mnemonic').waitFor({ timeout: 20_000 });
  return page.getByTestId('mnemonic').locator('li').allInnerTexts();
}

/**
 * Answers the backup quiz. The positions are chosen at random by the popup, so we read which
 * inputs it rendered and answer exactly those — the test cannot cheat, and neither can the UI.
 */
export async function completeQuiz(page: Page, words: readonly string[]): Promise<void> {
  const inputs = page.locator('[data-testid^="quiz-"]');
  const count = await inputs.count();
  // 🔒 Six words, always — there is no skip path. Raised from three alongside 24-word seeds so the
  // check still samples a quarter of the phrase (ADR-029 amendment).
  expect(count).toBe(6);
  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);
    const testId = (await input.getAttribute('data-testid')) ?? '';
    const index = Number(testId.replace('quiz-', ''));
    // ⚠️ FAIL LOUDLY on a short `words` array. This used to be `words[index] ?? ''`, which filled
    // an empty string — leaving `verify-backup` disabled, so Playwright hung on actionability
    // until timeout instead of failing. A caller passing a 12-element array against a 24-word
    // phrase saw a mysterious timeout rather than the mistake it actually made.
    const word = words[index];
    expect(word, `no word at index ${String(index)} — caller passed ${String(words.length)} words`)
      .toBeDefined();
    await input.fill(word ?? '');
  }
  await page.getByTestId('verify-backup').click();
}

/** Full create flow: welcome → passphrase → words → quiz → wallet. Returns the address. */
export async function createWallet(page: Page, passphrase = 'e2e-pass-123'): Promise<string> {
  await page.getByTestId('goto-create').click();
  await page.getByTestId('passphrase').fill(passphrase);
  await page.getByTestId('passphrase-confirm').fill(passphrase);
  await page.getByTestId('create').click();

  const words = await readMnemonic(page);
  await page.getByTestId('wrote-it-down').click();
  await completeQuiz(page, words);

  await page.getByTestId('address').waitFor({ timeout: 20_000 });
  return (await page.getByTestId('address').textContent()) ?? '';
}

export async function storageDump(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async () => chrome.storage.local.get(null));
}

/** The active-network preference key (`settings/network.ts`). */
export const NETWORK_KEY = 'qnovaa.network.v1';

/**
 * Forces the wallet onto BSC testnet by writing an EXPLICIT user preference.
 *
 * 🔒 Needed since ADR-027 (1.10.1). Wallets created by `createWallet` are stamped `netEra: 'v2'`
 * and therefore land on MAINNET, which is the product's intent — but most specs here are written
 * against testnet fixtures (tBNB labels, testnet.bscscan links, an empty curated token list). This
 * writes the same key the Settings toggle writes, so those specs pin testnet behaviour explicitly
 * rather than by silently inheriting a default that has now changed underneath them.
 *
 * ⚠️ Call it AFTER the wallet exists and BEFORE the screen under test mounts — `readNetwork` runs
 * once on popup mount, so a later write will not be picked up without a reopen.
 */
export async function forceTestnet(page: Page): Promise<void> {
  await page.evaluate(
    ({ key, chainId }) => chrome.storage.local.set({ [key]: JSON.stringify({ chainId }) }),
    { key: NETWORK_KEY, chainId: 97 },
  );
}

/**
 * Rewrites this profile's vault metadata to look like a wallet created BEFORE ADR-027 — i.e. a real
 * v0.1.2 user upgrading in place, whose meta blob has no `netEra` field because the field did not
 * exist yet.
 *
 * 🔒 This is the only honest way to test the "never silently moved onto mainnet" promise end to
 * end. Forcing the network key would prove something weaker (that an explicit choice is honoured);
 * this proves the FALLBACK itself resolves toward the safe chain for a legacy wallet.
 */
export async function makeWalletLegacy(page: Page): Promise<void> {
  await page.evaluate(
    ({ key }) => chrome.storage.local.set({ [key]: JSON.stringify({ backupVerified: true }) }),
    { key: META_KEY },
  );
}
