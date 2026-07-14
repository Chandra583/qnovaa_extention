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

/** Reads the 12 words off the "write these down" screen. */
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
  expect(count).toBe(3); // 🔒 three words, always — there is no skip path
  for (let i = 0; i < count; i++) {
    const input = inputs.nth(i);
    const testId = (await input.getAttribute('data-testid')) ?? '';
    const index = Number(testId.replace('quiz-', ''));
    await input.fill(words[index] ?? '');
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
