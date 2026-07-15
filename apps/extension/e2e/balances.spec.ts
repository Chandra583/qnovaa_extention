/**
 * Multi-chain balances dashboard e2e (phases.md 1.6.3 / 1.6.4).
 * The wallet screen shows the active-chain balance and read-only ETH/Polygon rows. We seed the
 * balance cache (what a refresh would write) so the assertion is deterministic without a chain.
 */
import { expect, test } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

const BAL_KEY = 'qnovaa.balances.v1';

test('dashboard: active balance + read-only ETH/Polygon rows', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);
    await unlockPopup(page, extensionId);

    // Seed the balance cache so the dashboard renders known values instantly.
    await page.evaluate(
      ({ key, addr }) => {
        const cache = {
          [addr.toLowerCase()]: {
            '97': { chainId: 97, wei: '1500000000000000000', fetchedAt: 1 }, // 1.5 tBNB
            '1': { chainId: 1, wei: '2000000000000000000', fetchedAt: 1 }, // 2 ETH
            '137': { chainId: 137, wei: '0', fetchedAt: 1 },
          },
        };
        return chrome.storage.local.set({ [key]: JSON.stringify(cache) });
      },
      { key: BAL_KEY, addr: address },
    );

    // 🔒 Block external RPC so the background refresh fails and the panel keeps the SEEDED cache —
    // this test asserts the render + read-only badges, not live balances (that's the anvil/manual
    // path). Without this the real public endpoints return the fresh address's real 0 and race us.
    await context.route(/^https?:\/\//, (route) => route.abort());

    // Reopen the wallet so the panel reads the seeded cache.
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('unlock-passphrase').click();
    await page.getByTestId('active-balance').waitFor({ timeout: 20_000 });

    // Active chain (tBNB) shows prominently.
    await expect(page.getByTestId('active-balance')).toHaveText('1.5');

    // 🔒 ETH and Polygon appear as READ-ONLY rows (you hold value but can't sign there).
    const eth = page.getByTestId('balance-1');
    await expect(eth).toContainText('2.0 ETH');
    await expect(eth).toContainText('Read-only');
    await expect(page.getByTestId('balance-137')).toContainText('Read-only');
  } finally {
    await context.close();
  }
});
