/**
 * Multi-chain balances dashboard e2e (phases.md 1.6.3 / 1.6.4).
 * The wallet screen shows the active-chain balance and read-only ETH/Polygon rows. We seed the
 * balance cache (what a refresh would write) so the assertion is deterministic without a chain.
 */
import { expect, test } from '@playwright/test';
import { addAuthenticator, createWallet, forceTestnet, launchExtension, openOnboarding, unlockPopup } from './helpers';

const BAL_KEY = 'qnovaa.balances.v1';

test('dashboard: active balance + read-only ETH/Polygon rows', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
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

/**
 * 🔒 THE PRIVACY CONTRACT OF 1.6.3 / FR-3.3, asserted end-to-end.
 *
 * Fiat display is OFF by default because "a price API call leaks which assets a user holds"
 * (phases.md 1.6.3). The regression this guards is the easy one to introduce: wire the price fetch
 * above the settings gate and everything looks identical on screen while every user who never asked
 * for it quietly phones a price API on each wallet open.
 */
test('🔒 fiat OFF by default ⇒ ZERO price requests leave the machine', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    let priceCalls = 0;
    await context.route(/coingecko/, (route) => {
      priceCalls += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);

    // The wallet screen has mounted and the balances panel has run its full load cycle.
    await expect(page.getByTestId('active-balance')).toBeVisible();
    await page.waitForTimeout(1500);

    expect(priceCalls, 'a price request was made with fiat display OFF').toBe(0);
    await expect(page.getByTestId('active-usd')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('🔒 fiat ON prices mainnet — but NEVER testnet, whose coins are worthless', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    // One handler decides everything, so there is no route-precedence ambiguity: the price call is
    // stubbed, and every other request (RPC) is aborted so the background balance refresh fails and
    // the panel keeps the SEEDED cache — same technique as the test above, which otherwise races us
    // and overwrites the seed with the fresh address's real zeros.
    await context.route(/^https?:\/\//, (route) => {
      if (route.request().url().includes('coingecko')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ binancecoin: { usd: 600 }, ethereum: { usd: 3000 } }),
        });
      }
      return route.abort();
    });

    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    const address = await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);

    await page.evaluate(
      ({ key, addr }) => {
        const cache = {
          [addr.toLowerCase()]: {
            '97': { chainId: 97, wei: '1500000000000000000', fetchedAt: 1 }, // 1.5 tBNB — WORTHLESS
            '56': { chainId: 56, wei: '2000000000000000000', fetchedAt: 1 }, // 2 BNB @ $600
            '1': { chainId: 1, wei: '1000000000000000000', fetchedAt: 1 }, // 1 ETH @ $3000
            '137': { chainId: 137, wei: '0', fetchedAt: 1 },
          },
        };
        return chrome.storage.local.set({ [key]: JSON.stringify(cache) });
      },
      { key: BAL_KEY, addr: address },
    );

    // Opt in, the way a user would.
    await page.getByTestId('goto-settings').click();
    await page.getByTestId('fiat-toggle').check();
    await page.getByTestId('settings-back').click();

    // Reopen so the panel re-reads the setting and the seeded cache.
    await unlockPopup(page, extensionId);

    await expect(page.getByTestId('usd-56')).toHaveText('≈ $1200.00');
    await expect(page.getByTestId('usd-1')).toHaveText('≈ $3000.00');

    // 🔒 The active chain is TESTNET. It holds 1.5 tBNB and must carry NO dollar figure — testnet
    // is the default network, and attaching value to play money there is the failure mode.
    await expect(page.getByTestId('active-usd')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
