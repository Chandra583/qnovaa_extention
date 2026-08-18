/**
 * Send flow e2e (phases.md 1.5.3) — the LOCAL parts (no chain).
 * Reachability, EIP-55 recipient validation, and the gate that a send is only reachable when
 * unlocked + backed up. The full build→simulate→sign→broadcast path is proven by unit tests
 * (stubbed RPC) now, and by the anvil e2e once Foundry is installed.
 */
import { expect, test, type Page } from '@playwright/test';
import { addAuthenticator, createWallet, forceTestnet, launchExtension, openOnboarding, unlockPopup } from './helpers';

const TOKENS_KEY = 'qnovaa.tokens.v1';
// A real checksummed BSC address (USDT) — the persisted-token parser requires valid EIP-55.
const USDT = '0x55d398326f99059fF775485246999027B3197955';

/** Seeds the persisted token store for a chain, exactly as a successful "Add token" would. */
async function seedToken(page: Page, chainId: number): Promise<void> {
  await page.evaluate(
    ([key, addr, chain]) => {
      const store = {
        [chain as string]: [{ address: addr as string, symbol: 'USDT', name: 'Tether USD', decimals: 18 }],
      };
      return chrome.storage.local.set({ [key as string]: JSON.stringify(store) });
    },
    [TOKENS_KEY, USDT, String(chainId)],
  );
}

test('send: reachable when unlocked, and validates the recipient (EIP-55)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);

    await page.getByTestId('goto-send').click();
    await expect(page.getByTestId('send-to')).toBeVisible();

    // 🔒 A malformed / bad-checksum address is flagged, and Review stays disabled.
    await page.getByTestId('send-to').fill('0xnot-an-address');
    await page.getByTestId('send-amount').fill('0.1');
    await expect(page.getByTestId('bad-recipient')).toBeVisible();
    await expect(page.getByTestId('send-review')).toBeDisabled();

    // A valid checksummed address clears the error and enables Review.
    await page.getByTestId('send-to').fill('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
    await expect(page.getByTestId('bad-recipient')).toHaveCount(0);
    await expect(page.getByTestId('send-review')).toBeEnabled();

    await page.getByTestId('send-back').click();
    await expect(page.getByTestId('goto-send')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('send: asset selector shows native + the custom-token entry (testnet has no curated list)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);
    await page.getByTestId('goto-send').click();

    // Default asset is native tBNB; 🔒 testnet (97) ships NO curated tokens (none invented).
    await expect(page.getByTestId('asset-native')).toHaveText('tBNB');
    await expect(page.getByTestId('asset-USDT')).toHaveCount(0);

    // ⚠️ TWO STEPS SINCE 1.11.5, deliberately. Import is now look-up-then-confirm: the contract is
    // read first and its symbol, name and DECIMALS are shown for the user to check before anything
    // is added. Decimals decide where the decimal point lands on every later transfer, so being
    // shown them before committing is the point of the extra tap — `custom-token-add` no longer
    // exists until a contract has actually been read.
    await page.getByTestId('asset-add').click();
    await expect(page.getByTestId('custom-token')).toBeVisible();
    await page.getByTestId('custom-token').fill('0xnot-a-contract');
    await page.getByTestId('custom-token-lookup').click();
    await expect(page.getByTestId('notice')).toContainText(/token|address/i);
  } finally {
    await context.close();
  }
});

test('a PERSISTED token shows as a default chip on testnet — no re-pasting the contract', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);

    // A token the user added on a PRIOR session (testnet curated list is empty, so this can only
    // come from persistence). Seed before opening Send — SendFlow reads the store on mount.
    await seedToken(page, 97);

    await page.getByTestId('goto-send').click();

    // The native chip is still there, and the persisted USDT is now a selectable chip beside it.
    await expect(page.getByTestId('asset-native')).toHaveText('tBNB');
    const chip = page.getByTestId('asset-USDT');
    await expect(chip).toHaveText('USDT');
    await chip.click();
    // Selecting it switches the amount label to the token symbol — proof it is a real asset choice.
    await expect(page.getByTestId('send-amount-label')).toContainText('USDT');
  } finally {
    await context.close();
  }
});

test('🔒 wipe clears the persisted token store — no residue of the previous holder', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false);
    await page.reload();
    await createWallet(page);
    // 🔒 ADR-027: a wallet created under this build lands on MAINNET. These specs are written
    // against testnet fixtures (tBNB, no curated list), so pin testnet EXPLICITLY rather than
    // inheriting a default that has changed underneath them.
    await forceTestnet(page);
    await unlockPopup(page, extensionId);
    await seedToken(page, 97);

    await page.getByTestId('wipe').click();
    await page.getByTestId('wipe-confirm').fill('WIPE');
    await page.getByTestId('wipe-go').click();

    await expect
      .poll(async () => page.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k] ?? null), TOKENS_KEY))
      .toBeNull();
  } finally {
    await context.close();
  }
});
