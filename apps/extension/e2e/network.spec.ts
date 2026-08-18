/**
 * Network selection & mainnet opt-in e2e (phases.md 1.8.5).
 *
 * The bug that produced this task: the founder sent 0.005 BNB from MetaMask, it landed on BSC
 * MAINNET (56), and the wallet — hardcoded to testnet, with 56 in no screen at all — showed three
 * accurate zeros. These specs pin both halves of the fix: funds are never invisible again, and
 * mainnet is never reached by accident.
 *
 * 🔒 The load-bearing spec is the first one: testnet is the default AND no key is written until
 * the user chooses. `webauthn.spec.ts` asserts the exact at-rest key set, so a lazy default-write
 * would break it there — this asserts it here, where the intent lives.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, makeWalletLegacy, openOnboarding, unlockPopup } from './helpers';

const BAL_KEY = 'qnovaa.balances.v1';
const NET_KEY = 'qnovaa.network.v1';

async function freshWallet(
  context: BrowserContext,
  extensionId: string,
): Promise<{ page: Page; address: string }> {
  const page = await openOnboarding(context, extensionId);
  await addAuthenticator(page, false);
  await page.reload();
  const address = await createWallet(page);
  await unlockPopup(page, extensionId);
  return { page, address };
}

/**
 * A wallet exactly as a **v0.1.2 user** has it: created, then its meta stripped of the ADR-027 era
 * stamp, so the wallet predates the mainnet default.
 *
 * 🔒 Most specs below assert that NO network preference key exists, so they cannot simply write one
 * to force testnet — that would prove the weaker claim that an explicit choice is honoured. They
 * need the FALLBACK itself to resolve to 97, which is the promise ADR-027 actually makes to
 * existing users: never silently moved onto a chain that spends real money.
 *
 * The reopen matters: `readNetwork` runs once on popup mount, so the era edit must precede it.
 */
async function legacyWallet(
  context: BrowserContext,
  extensionId: string,
): Promise<{ page: Page; address: string }> {
  const { page, address } = await freshWallet(context, extensionId);
  await makeWalletLegacy(page);
  await unlockPopup(page, extensionId);
  return { page, address };
}

/** Seeds the balance cache — 0.005 BNB on mainnet, nothing anywhere else. The real scenario. */
async function seedBalances(page: Page, address: string): Promise<void> {
  await page.evaluate(
    ({ key, addr }) => {
      const cache = {
        [addr.toLowerCase()]: {
          '97': { chainId: 97, wei: '0', fetchedAt: 1 },
          '56': { chainId: 56, wei: '5000000000000000', fetchedAt: 1 }, // 0.005 BNB — the money
          '1': { chainId: 1, wei: '0', fetchedAt: 1 },
          '137': { chainId: 137, wei: '0', fetchedAt: 1 },
        },
      };
      return chrome.storage.local.set({ [key]: JSON.stringify(cache) });
    },
    { key: BAL_KEY, addr: address },
  );
}

async function networkKey(page: Page): Promise<unknown> {
  return page.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k] ?? null), NET_KEY);
}

/**
 * Blocks live RPC for the whole test, BEFORE any wallet screen mounts.
 *
 * Order matters and cost me a debug cycle: seeding the cache after the panel has already mounted
 * races the in-flight `refreshBalances`, which then lands and overwrites the seed with the fresh
 * wallet's real (zero) balances. Blocking first means every refresh fails, and `refreshBalances`
 * keeps last-known by design — so the seed is what renders, deterministically.
 */
async function blockRpc(context: BrowserContext): Promise<void> {
  await context.route(/^https?:\/\//, (route) => route.abort());
}

/**
 * ⚠️ RENAMED 2026-08-17, REBASED ON `legacyWallet` 2026-08-18 (ADR-027). This was "DEFAULT IS
 * TESTNET" — a name now false about the product: a wallet set up under this build lands on MAINNET.
 * What this spec pins is the FALLBACK for a **v0.1.2 wallet**, whose meta carries no era stamp. That
 * is the half worth proving end-to-end — an existing user is never silently moved onto real money —
 * and it is the half a naive constant-flip would have broken. The fresh-install→mainnet leg is a
 * unit concern, covered at `popup/settings/network.test.ts`.
 */
test('🔒 an EXISTING wallet stays on TESTNET, and nothing is written until the user chooses', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page } = await legacyWallet(context, extensionId);

    await page.getByTestId('goto-settings').click();
    await expect(page.getByTestId('network-active')).toHaveText('BNB Smart Chain Testnet');

    // 🔒 The C3 guard at the seam: reading the default must not create a key. If this ever fails,
    // webauthn.spec.ts's exact-key-set assertion breaks too — and that one is load-bearing.
    expect(await networkKey(page), 'reading the default wrote a storage key').toBeNull();
  } finally {
    await context.close();
  }
});

test('🔒 THE REPORTED BUG: mainnet funds are visible while still on testnet', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await blockRpc(context);
    const { page, address } = await legacyWallet(context, extensionId);
    await seedBalances(page, address);
    // Reopen: the vault re-locks on every popup open (ADR-002), so this is the real user path.
    await unlockPopup(page, extensionId);

    // Still on testnet — the hero is tBNB and reads zero, which is the honest number…
    await expect(page.getByTestId('active-balance')).toHaveText('0.0');

    // …and the money is RIGHT THERE, which is the whole point of 1.8.5.3.
    const mainnetRow = page.getByTestId('balance-56');
    await expect(mainnetRow).toContainText('0.005 BNB');
    await expect(mainnetRow).toContainText('BNB Smart Chain');
  } finally {
    await context.close();
  }
});

test('🔒 the read-only badge tracks the ACTIVE chain, not isSignCapable', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await blockRpc(context);
    const { page, address } = await legacyWallet(context, extensionId);
    await seedBalances(page, address);
    await unlockPopup(page, extensionId);

    // 🔒 isSignCapable(56) is TRUE, so the old predicate rendered mainnet with NO badge — telling
    // the user they could spend funds this screen gives them no way to spend. While we sit on 97,
    // mainnet IS read-only, and it must say so.
    await expect(page.getByTestId('balance-56')).toContainText('Read-only');
    await expect(page.getByTestId('balance-1')).toContainText('Read-only');
  } finally {
    await context.close();
  }
});

test('🔒 mainnet requires an explicit confirm — cancelling leaves you on testnet', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page } = await legacyWallet(context, extensionId);
    await page.getByTestId('goto-settings').click();

    await page.getByTestId('network-mainnet').click();
    await expect(page.getByTestId('network-confirm')).toBeVisible();
    // 🔒 Nothing is committed while the confirm is merely showing.
    expect(await networkKey(page), 'mainnet was written before the user confirmed').toBeNull();
    await expect(page.getByTestId('network-active')).toHaveText('BNB Smart Chain Testnet');

    await page.getByTestId('network-confirm-cancel').click();
    await expect(page.getByTestId('network-confirm')).toHaveCount(0);
    expect(await networkKey(page)).toBeNull();
  } finally {
    await context.close();
  }
});

test('confirming switches to mainnet, and it survives a reopen', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await blockRpc(context);
    const { page, address } = await legacyWallet(context, extensionId);
    await seedBalances(page, address);
    await page.getByTestId('goto-settings').click();

    // 🔒 ADR-027 (1.10.1): opt into test networks BEFORE switching, or this spec cannot see its own
    // result. `shouldShowNetworkSelector` is `showTestNetworks || activeChainId === 97`, so the
    // moment the confirm sets 56 the whole Network block — `network-active` included — unmounts in
    // the same commit as the switch, and the assertion below races a disappearing element. Opting
    // in keeps the selector mounted, so the switch stays directly observable. (This is also the
    // only place the new Advanced opt-in is exercised end-to-end.)
    await page.getByTestId('advanced-testnets-toggle').check();
    await page.getByTestId('network-mainnet').click();
    await page.getByTestId('network-confirm-go').click();

    await expect(page.getByTestId('network-active')).toHaveText('BNB Smart Chain');
    expect(await networkKey(page)).not.toBeNull();

    // The choice persists across a full lock/unlock cycle, and mainnet is now what you spend from.
    await unlockPopup(page, extensionId);
    await expect(page.getByTestId('active-balance')).toHaveText('0.005');
    // Testnet has swapped into the read-only list.
    await expect(page.getByTestId('balance-97')).toContainText('Read-only');
  } finally {
    await context.close();
  }
});

/**
 * 🔒 REPLACES "switches network straight from the wallet screen" (1.8.5.1), whose subject 1.10.1
 * deliberately removed: ADR-027 took `NetworkToggle` off `WalletScreen` entirely, so mainnet is no
 * longer one careless tap from the balance view. The old spec is not deleted, it is INVERTED — the
 * guarantee is now the ABSENCE of that control, pinned here so the removal cannot silently regress
 * (a re-added toggle would make this fail, which is the point).
 */
test('🔒 the wallet screen has NO network selector — mainnet is never one careless tap away', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await blockRpc(context);
    const { page, address } = await legacyWallet(context, extensionId);
    await seedBalances(page, address);
    await unlockPopup(page, extensionId); // reopen with the seeded cache, on the wallet screen

    // Still testnet, hero reads tBNB zero — the state the old spec started from.
    await expect(page.getByTestId('active-balance')).toHaveText('0.0');

    // …but there is no way to leave it from here. Network selection lives in Settings only.
    await expect(page.getByTestId('network-active')).toHaveCount(0);
    await expect(page.getByTestId('network-mainnet')).toHaveCount(0);
    await expect(page.getByTestId('network-confirm')).toHaveCount(0);

    // 🔒 And reaching the wallet screen selects nothing by itself — no key is written.
    expect(await networkKey(page)).toBeNull();
  } finally {
    await context.close();
  }
});

/**
 * 🔒 The leg RESCUED from the spec above: leaving mainnet is the safe direction, so it is instant
 * and unconfirmed, while entering mainnet is guarded. Nothing else in the suite asserted this, so
 * deleting the wallet-screen spec without rehoming it would have dropped a real guarantee silently.
 */
test('🔒 the confirm guards only the dangerous direction — leaving mainnet is instant', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await blockRpc(context);
    const { page, address } = await legacyWallet(context, extensionId);
    await seedBalances(page, address);
    await page.getByTestId('goto-settings').click();
    await page.getByTestId('advanced-testnets-toggle').check();

    // Into mainnet: guarded, and nothing is written until the confirm is taken.
    await page.getByTestId('network-mainnet').click();
    await expect(page.getByTestId('network-confirm')).toBeVisible();
    expect(await networkKey(page), 'mainnet written before confirm').toBeNull();
    await page.getByTestId('network-confirm-go').click();
    await expect(page.getByTestId('network-active')).toHaveText('BNB Smart Chain');

    // Back out to testnet: it takes effect immediately, and no confirm ever appears.
    await page.getByTestId('network-testnet').click();
    await expect(page.getByTestId('network-active')).toHaveText('BNB Smart Chain Testnet');
    await expect(page.getByTestId('network-confirm')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

/**
 * ⚠️ RENAMED 2026-08-18. Was "wipe returns the device to testnet". Post-ADR-027 a wiped device has
 * no vault, so it comes back on the FRESH-INSTALL default — which is mainnet — and that is
 * intended: there is nothing left to lose and no existing user to move. What the wipe must still
 * guarantee, and what this asserts, is that no network PREFERENCE survives it.
 */
test('🔒 wipe leaves no network preference behind — the next wallet starts from the default', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page } = await legacyWallet(context, extensionId);
    await page.getByTestId('goto-settings').click();
    await page.getByTestId('network-mainnet').click();
    await page.getByTestId('network-confirm-go').click();
    expect(await networkKey(page)).not.toBeNull();
    await page.getByTestId('settings-back').click();

    await page.getByTestId('wipe').click();
    await page.getByTestId('wipe-confirm').fill('WIPE');
    await page.getByTestId('wipe-go').click();

    await expect.poll(async () => networkKey(page)).toBeNull();
  } finally {
    await context.close();
  }
});
