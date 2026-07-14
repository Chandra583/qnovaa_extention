/** Smoke test (phases.md 1.0/1.1 DONE): the built extension loads unpacked and the popup
 *  spawns the crypto worker, completing a typed PING/PONG across the boundary. */
import { expect, test } from '@playwright/test';
import { launchExtension, openPopup } from './helpers';

test('popup loads and completes a worker round-trip', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await expect(page.getByRole('heading', { name: 'QNovaa' })).toBeVisible();
    await expect(page.getByTestId('roundtrip')).toHaveText('worker round-trip OK');
    // A fresh profile has no vault. The popup does NOT onboard — it hands off to the full tab,
    // because a stray click closes the popup and would destroy an un-persisted wallet mid-flow.
    await expect(page.getByTestId('goto-onboarding')).toBeVisible();
  } finally {
    await context.close();
  }
});
