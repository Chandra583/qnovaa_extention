/**
 * Incoming transfer history e2e (phases.md 1.5.7; keyless proxy + on-by-default in 1.5.10).
 *
 * The reported bug in one sentence: money arrives, the balance moves, and Activity shows nothing.
 * Since 1.5.10 receives "just work" with NO key — the wallet asks a QNovaa proxy on the user's
 * behalf. (In this test build no proxy URL is configured, so the keyless provider falls back to
 * calling api.etherscan.io directly with no key; the CLIENT flow — default-on, renders receives,
 * off-switch, BYO-key — is identical and is what these specs pin.)
 *
 * 🔒 The privacy contract now lives in the OFF-SWITCH test: disabling incoming transfers sends
 * ZERO requests. That is the regression a future refactor is most likely to cause — wire the fetch
 * above the gate and everything still "works" while a disabled user silently talks to an explorer.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

const LEDGER_KEY = 'qnovaa.tx.pending.v1';
const SETTINGS_KEY = 'qnovaa.history.settings.v1';
const SENDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const IN_HASH = '0xdef0000000000000000000000000000000000000000000000000000000000def';
const OUT_HASH = '0xabc0000000000000000000000000000000000000000000000000000000000abc';
const TOKEN_HASH = '0xf00d000000000000000000000000000000000000000000000000000000000f00';
const USDT = '0x55d398326f99059fF775485246999027B3197955';
const API_KEY = 'E2EKEY1234567890ABCDEFGHIJKLMNOPQR';

const EMPTY_OK = { status: '0', message: 'No transactions found', result: [] };

/** The chain our fixtures live on. Activity now fans out over ALL chains (1.5.10), so the
 *  interceptors answer with the fixture ONLY for this chain and empty for the others — exactly as
 *  the real explorer would, where each chain has its own history. */
const FIXTURE_CHAIN = '97';

/**
 * Counts every request that reaches the explorer, records the last URL, and answers with `body`
 * for the fixture chain (empty for every other chain in the multi-chain fan-out).
 */
async function interceptEtherscan(
  page: Page,
  body: unknown,
): Promise<{ hits: () => number; lastUrl: () => string }> {
  let hits = 0;
  let lastUrl = '';
  await page.route('**/api.etherscan.io/**', async (route) => {
    hits += 1;
    const url = route.request().url();
    lastUrl = url;
    const onFixtureChain = new URL(url).searchParams.get('chainid') === FIXTURE_CHAIN;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(onFixtureChain ? body : EMPTY_OK),
    });
  });
  return { hits: () => hits, lastUrl: () => lastUrl };
}

/**
 * Routes by `action` (task 1.5.8): each refresh fires a `txlist` (native) and a `tokentx` (BEP-20)
 * per chain. Serves the fixtures on the fixture chain only; every other chain gets empty results.
 */
async function interceptByAction(
  page: Page,
  bodies: { txlist: unknown; tokentx: unknown },
): Promise<void> {
  await page.route('**/api.etherscan.io/**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const onFixtureChain = params.get('chainid') === FIXTURE_CHAIN;
    const body = !onFixtureChain
      ? EMPTY_OK
      : params.get('action') === 'tokentx'
        ? bodies.tokentx
        : bodies.txlist;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** One inbound BEP-20 transfer, in Etherscan's `tokentx` shape. `to` MUST be the wallet's address. */
function inboundTokenTx(to: string): unknown {
  return {
    status: '1',
    message: 'OK',
    result: [
      {
        hash: TOKEN_HASH,
        from: SENDER,
        contractAddress: USDT,
        to,
        value: '25000000000000000000', // 25 USDT (18 decimals on BSC)
        tokenName: 'Tether USD',
        tokenSymbol: 'USDT',
        tokenDecimal: '18',
        nonce: '4',
        blockNumber: '50',
        timeStamp: '1752600100',
      },
    ],
  };
}

/**
 * One inbound native transfer, in Etherscan's txlist shape (every field a string).
 * `to` MUST be the wallet's real address — `createWallet` generates a random one, and a fixture
 * hardcoding some other address would test the "someone else's transfer" path by accident.
 */
function inboundTxList(to: string): unknown {
  return {
    status: '1',
    message: 'OK',
    result: [
      {
        hash: IN_HASH,
        from: SENDER,
        to,
        value: '5000000000000000', // 0.005 BNB — the exact amount from the bug report
        nonce: '3',
        blockNumber: '42',
        timeStamp: '1752600000',
        isError: '0',
      },
    ],
  };
}

/** Stores the user's OWN key (the BYO-key override — routes direct to Etherscan with the key). */
async function setUserKey(page: Page): Promise<void> {
  await page.evaluate(
    ([key, apiKey]) => chrome.storage.local.set({ [key as string]: JSON.stringify({ enabled: true, apiKey }) }),
    [SETTINGS_KEY, API_KEY],
  );
}

/** Turns the feature OFF (the privacy escape hatch — nothing should reach the network). */
async function disableHistory(page: Page): Promise<void> {
  await page.evaluate(
    (key) => chrome.storage.local.set({ [key]: JSON.stringify({ enabled: false, apiKey: '' }) }),
    SETTINGS_KEY,
  );
}

/** Seeds the ledger exactly as a broadcast would — an outgoing send from `from`. */
async function seedLocalSend(page: Page, from: string): Promise<void> {
  await page.evaluate(
    ([key, hash, sender, to]) => {
      const tx = {
        hash,
        chainId: 97,
        from: sender,
        nonce: 0,
        to,
        valueWei: '100000000000000000',
        label: '0.1 tBNB',
        submittedAt: 1,
        status: 'pending',
      };
      return chrome.storage.local.set({ [key as string]: JSON.stringify({ [hash as string]: tx }) });
    },
    [LEDGER_KEY, OUT_HASH, from, SENDER],
  );
}

/** A fresh wallet, unlocked. Returns its REAL address — every fixture must be built against it. */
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

test('🔒 NO proxy configured: fails CLOSED with an honest notice and ZERO requests (1.5.10)', async () => {
  // ⚠️ This test replaced an "ON BY DEFAULT works out of the box" assertion that was passing for
  // the WRONG reason. `VITE_HISTORY_PROXY_URL` is unset in a dev/CI build, and the shell used to
  // claim `keyless: true` anyway — which suppressed the core's empty-key guard, sent a keyless
  // request to Etherscan, and rendered "Etherscan rejected that API key" for a key the user never
  // entered. The old test's intercept made that broken request succeed, hiding the bug.
  //
  // The out-of-the-box happy path needs a DEPLOYED proxy baked in at build time; it is covered as
  // a unit test in src/config/history.test.ts, and gets e2e coverage once the proxy ships.
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    const probe = await interceptEtherscan(page, inboundTxList(address));
    await seedLocalSend(page, address);

    await page.getByTestId('goto-activity').click();

    // The honest notice — actionable, and about a key the user actually could add.
    const notice = page.getByTestId('notice');
    await expect(notice).toContainText('Add your Etherscan API key');
    // 🔒 NOT the false accusation, and NOT in danger tone — nothing is wrong with the user's setup.
    await expect(notice).not.toContainText('rejected');
    await expect(notice).not.toHaveClass(/notice--danger/);

    // 🔒 The point: nothing reached the network at all.
    expect(probe.hits()).toBe(0);

    // 🔒 And the local ledger is untouched — a missing proxy degrades, it never erases.
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('🔒 DISABLING incoming transfers sends ZERO requests — the privacy off-switch', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    const probe = await interceptEtherscan(page, inboundTxList(address));
    await disableHistory(page);

    await seedLocalSend(page, address);
    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    // Give any stray fetch a chance to happen before we assert it didn't.
    await page.waitForTimeout(500);

    expect(probe.hits(), 'the feature is OFF and a request still reached the network').toBe(0);
    // ...and the user is told how to get incoming rows back, rather than left guessing.
    await expect(page.getByTestId('history-hint')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('🔒 BYO key: supplying your own key routes DIRECT to Etherscan, with the apikey attached', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    const probe = await interceptEtherscan(page, inboundTxList(address));
    await setUserKey(page);

    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    // The user's own key path attaches apikey to the request (default/proxy path would not).
    expect(new URL(probe.lastUrl()).searchParams.get('apikey')).toBe(API_KEY);
  } finally {
    await context.close();
  }
});

test('an inbound BEP-20 transfer appears as a + row with the token symbol (1.5.8)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    // Native index is empty; the token index carries the USDT deposit — the row must still appear.
    await interceptByAction(page, { txlist: EMPTY_OK, tokentx: inboundTokenTx(address) });
    // A user key routes direct to Etherscan, which is what this intercept models. (Without one, a
    // dev build has no proxy either, so it correctly makes no request at all — see the
    // fail-closed test above.)
    await setUserKey(page);

    await page.getByTestId('goto-activity').click();

    const row = page.getByTestId('activity-row');
    await expect(row).toHaveCount(1);
    await expect(page.getByTestId('activity-amt')).toHaveText('+25.0 USDT');
    await expect(page.getByTestId('activity-link')).toHaveAttribute('href', /testnet\.bscscan\.com\/tx\/0xf00d/);
  } finally {
    await context.close();
  }
});

test('🔒 a rejected key NEVER blanks the local ledger — it degrades, it does not erase', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    await interceptEtherscan(page, { status: '0', message: 'NOTOK', result: 'Invalid API Key' });
    await setUserKey(page);
    await seedLocalSend(page, address);

    await page.getByTestId('goto-activity').click();

    // The send is still there. This is the invariant that matters: a third party having a bad day
    // must never cost the user the history they own.
    const row = page.getByTestId('activity-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('0.1 tBNB');
    await expect(page.getByTestId('notice')).toContainText('rejected');
  } finally {
    await context.close();
  }
});

test('🔒 the API key never renders into the page', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page, address } = await freshWallet(context, extensionId);
    await interceptEtherscan(page, inboundTxList(address));
    await setUserKey(page);

    await page.getByTestId('goto-activity').click();
    await expect(page.getByTestId('activity-row')).toHaveCount(1);
    const text = await page.evaluate(() => document.body.innerText);
    expect(text, 'the API key leaked into the activity screen').not.toContain(API_KEY);

    // In Settings it is bound to an input, but a masked one — a popup gets opened in public.
    await page.getByTestId('activity-back').click();
    await page.getByTestId('goto-settings').click();
    await expect(page.getByTestId('history-key')).toHaveAttribute('type', 'password');
    const settingsText = await page.evaluate(() => document.body.innerText);
    expect(settingsText, 'the API key leaked as settings text').not.toContain(API_KEY);
  } finally {
    await context.close();
  }
});

test('wipe clears the Etherscan key — no residue linking the device to an account', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { page } = await freshWallet(context, extensionId);
    await setUserKey(page);

    await page.getByTestId('wipe').click();
    await page.getByTestId('wipe-confirm').fill('WIPE');
    await page.getByTestId('wipe-go').click();

    await expect
      .poll(async () => page.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k] ?? null), SETTINGS_KEY))
      .toBeNull();
  } finally {
    await context.close();
  }
});
