/** Smoke test (phases.md 1.0 DONE): built extension loads unpacked, popup renders. */
import { chromium, expect, test } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

test('popup renders "QNovaa — scaffold OK"', async () => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', // new headless supports MV3 extensions
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`],
  });
  try {
    // the MV3 service worker registering IS part of the assertion
    const worker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).host;

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.getByText('QNovaa — scaffold OK')).toBeVisible();
    // task 1.1: popup spawns the crypto worker and completes a typed PING/PONG
    await expect(page.getByTestId('roundtrip')).toHaveText('worker round-trip OK');

    // task 1.2: create a real wallet end-to-end (generate → derive → seal → persist)
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 15_000 });
  } finally {
    await context.close();
  }
});
