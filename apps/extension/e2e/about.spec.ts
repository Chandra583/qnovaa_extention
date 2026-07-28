/**
 * Settings → About: version display + beta feedback link (phases.md 1.8.3).
 *
 * Why this exists: a closed beta runs on bug reports, and a bug report without a build number is
 * an anecdote. The version shown here has to be the version Chrome actually installed — so the
 * first spec compares the rendered string against the LIVE manifest rather than a literal, which
 * is the only assertion that can catch the drift ADR-003 is written to prevent.
 *
 * 🔒 The second spec is the negative one: this build configures no `VITE_FEEDBACK_URL`, and the
 * About block must therefore render NO link at all. A dead support link is worse than a missing
 * one — the tester clicks it, sees a 404 or nothing, and assumes the report was filed.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

async function freshWalletOnSettings(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await openOnboarding(context, extensionId);
  await addAuthenticator(page, false);
  await page.reload();
  await createWallet(page);
  await unlockPopup(page, extensionId);
  await page.getByTestId('goto-settings').click();
  return page;
}

test('the version shown is the version Chrome installed (ADR-003 — no drift)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await freshWalletOnSettings(context, extensionId);

    // The live manifest, read from the running extension — not a copy of it.
    const shipped = await page.evaluate(() => chrome.runtime.getManifest().version);
    expect(shipped, 'the extension reported no version').toBeTruthy();

    await expect(page.getByTestId('app-version')).toHaveText(`QNovaa v${shipped}`);

    // The dev fallback must never reach a real install: seeing it here means the manifest read
    // failed and every future bug report carries a useless build number.
    await expect(page.getByTestId('app-version')).not.toContainText('0.0.0-dev');
  } finally {
    await context.close();
  }
});

test('🔒 no feedback URL configured → NO link rendered, not a dead one', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await freshWalletOnSettings(context, extensionId);

    // The About block is present…
    await expect(page.getByTestId('app-version')).toBeVisible();
    // …and the unconfigured link is absent rather than broken.
    await expect(page.getByTestId('feedback-link')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('🔒 the About block leaks nothing: no address anywhere in its markup', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);
    await unlockPopup(page, extensionId);
    await page.getByTestId('goto-settings').click();

    // The whole point of 1.8.3's 🔒 note: a support surface is not consent to share the address
    // (SECURITY.md A7). If a future refactor ever prefills a form with `?from=0x…`, this fails.
    const about = await page.getByTestId('app-version').locator('xpath=..').innerHTML();
    expect(about.toLowerCase()).not.toContain(address.toLowerCase());
    expect(about).not.toContain('0x');
  } finally {
    await context.close();
  }
});
