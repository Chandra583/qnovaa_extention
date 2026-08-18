/**
 * Token import, spoof detection, and the image-egress proof (phases.md 1.11.6).
 *
 * 🔒 THE FIRST TEST HERE IS THE ONLY THING IN THIS REPO THAT CAN PROVE THE NO-REMOTE-IMAGES CLAIM.
 * Compliance Pass 2 regexes `https?://` out of `dist/**\/*.js` — not HTML, not CSS, not PNG, not
 * JSON — and MV3's CSP accepts only `script-src` / `object-src` / `worker-src`, so it has no
 * `img-src` to enforce. A remote `<img>` would be caught by NEITHER, and a green Pass 2 says
 * nothing about it. Only counting requests at the browser does.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ERC20, MULTICALL3, MULTICALL3_ADDRESS } from '@qnovaa/core';
import { addAuthenticator, createWallet, launchExtension, openOnboarding, unlockPopup } from './helpers';

/** Curated on BSC mainnet — the contract a spoof would impersonate. */
const CURATED_USDT = '0x55d398326f99059fF775485246999027B3197955';
/** Not curated, no symbol collision: the clean-import case. */
const MY_TOKEN = '0x1234567890AbcdEF1234567890aBcdef12345678';
/** A different contract that also reports "USDT" — exactly how a spoof is built. */
const SPOOF = '0x000000000000000000000000000000000000dEaD';

interface ChainToken {
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
}

/**
 * Answers the JSON-RPC calls `fetchToken` and the balance panel make, and **aborts everything
 * else** — so a request to any other host fails loudly rather than silently succeeding.
 *
 * One handler decides everything, so there is no route-precedence ambiguity (the lesson
 * `balances.spec.ts` already records).
 */
async function stubChain(
  context: BrowserContext,
  tokens: Record<string, ChainToken | 'no-contract'>,
  /** Every image request the page attempts is pushed here — see the egress test. */
  imageRequests?: string[],
): Promise<void> {
  const byAddress = new Map(Object.entries(tokens).map(([k, v]) => [k.toLowerCase(), v]));

  await context.route(/^https?:\/\//, async (route) => {
    if (route.request().resourceType() === 'image') {
      imageRequests?.push(route.request().url());
      return route.abort();
    }
    const body = route.request().postDataJSON() as { method?: string; params?: unknown[] } | null;
    const method = body?.method;

    const reply = (result: unknown): Promise<void> =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
      });

    if (method === 'eth_getBalance') {
      return reply('0x0');
    }
    if (method === 'eth_getCode') {
      const addr = String(body?.params?.[0] ?? '').toLowerCase();
      const entry = byAddress.get(addr);
      // 🔒 '0x' is the answer for an address with no contract — the signal `isContract` needs.
      return reply(entry === undefined || entry === 'no-contract' ? '0x' : '0x60806040');
    }
    if (method === 'eth_call') {
      const call = (body?.params?.[0] ?? {}) as { to?: string; data?: string };
      const to = (call.to ?? '').toLowerCase();
      const selector = (call.data ?? '').slice(0, 10);

      // Balance batching: answer aggregate3 with a zero balance for every inner call, so the
      // dashboard renders without the panel falling back to per-token reads.
      if (to === MULTICALL3_ADDRESS.toLowerCase()) {
        const inner = MULTICALL3.decodeFunctionData('aggregate3', call.data ?? '0x')[0] as readonly unknown[];
        return reply(
          MULTICALL3.encodeFunctionResult('aggregate3', [
            inner.map(() => ({
              success: true,
              returnData: ERC20.encodeFunctionResult('balanceOf', [0n]),
            })),
          ]),
        );
      }

      const entry = byAddress.get(to);
      if (entry === undefined || entry === 'no-contract') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'execution reverted' } }),
        });
      }
      if (selector === ERC20.getFunction('decimals')?.selector) {
        return reply(ERC20.encodeFunctionResult('decimals', [entry.decimals]));
      }
      if (selector === ERC20.getFunction('symbol')?.selector) {
        return reply(ERC20.encodeFunctionResult('symbol', [entry.symbol]));
      }
      if (selector === ERC20.getFunction('name')?.selector) {
        return reply(ERC20.encodeFunctionResult('name', [entry.name]));
      }
      if (selector === ERC20.getFunction('balanceOf')?.selector) {
        return reply(ERC20.encodeFunctionResult('balanceOf', [0n]));
      }
    }
    return route.abort();
  });
}

/** A fresh wallet on its default network (mainnet, per ADR-027). */
async function freshWallet(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await openOnboarding(context, extensionId);
  await addAuthenticator(page, false);
  await page.reload();
  await createWallet(page);
  await unlockPopup(page, extensionId);
  return page;
}

test('🔒 ZERO image requests leave the machine — token artwork is generated or bundled, never fetched', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    // 🔒 Counted, not merely blocked. Aborting alone would make this vacuous: a blocked request was
    // still ATTEMPTED, and attempting it is the disclosure. `resourceType()` is the browser's own
    // classification, so it catches an <img>, a CSS background and a favicon alike.
    const imageRequests: string[] = [];

    // ⚠️ THE CHAIN MUST BE STUBBED, NOT ABORTED, AND THAT IS THE WHOLE TEST.
    // The first version of this spec aborted every request. With no balances, the token list was
    // EMPTY — so `TokenMark` never mounted, no artwork was ever rendered, and the assertion passed
    // while proving nothing. It was caught by deliberately injecting a remote <img> into TokenMark
    // and watching this test stay green. Rows must actually render for the count to mean anything.
    await stubChain(
      context,
      { [MY_TOKEN]: { symbol: 'MYTK', name: 'My Token', decimals: 8 } },
      imageRequests,
    );

    const page = await freshWallet(context, extensionId);
    await expect(page.getByTestId('active-balance')).toBeVisible();

    // Import one, so a user-added row with its own mark renders alongside the pinned curated set.
    await page.getByTestId('import-token').click();
    await page.getByTestId('custom-token').fill(MY_TOKEN);
    await page.getByTestId('custom-token-lookup').click();
    await page.getByTestId('custom-token-add').click();

    // 🔒 The precondition for this test meaning anything: artwork is actually on screen.
    const marks = page.locator('.token__mark');
    await expect(marks.first()).toBeVisible();
    expect(await marks.count(), 'no token marks rendered — the egress count would be vacuous')
      .toBeGreaterThan(0);

    await page.waitForTimeout(1500);

    expect(
      imageRequests.length,
      `an image was requested from the network: ${imageRequests.join(', ')}`,
    ).toBe(0);
  } finally {
    await context.close();
  }
});

test('imports a token by contract address from Home, reading its metadata from chain', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await stubChain(context, {
      [MY_TOKEN]: { symbol: 'MYTK', name: 'My Token', decimals: 8 },
    });
    const page = await freshWallet(context, extensionId);

    await page.getByTestId('import-token').click();
    await page.getByTestId('custom-token').fill(MY_TOKEN);
    await page.getByTestId('custom-token-lookup').click();

    // 🔒 The preview shows DECIMALS before anything is added — they decide where the decimal point
    // lands on every later transfer, so the user sees what the contract actually claimed.
    await expect(page.getByTestId('preview-symbol')).toHaveText('MYTK');
    await expect(page.getByTestId('preview-decimals')).toHaveText('8');
    await expect(page.getByTestId('spoof-warning')).toHaveCount(0);

    await page.getByTestId('custom-token-add').click();
    await expect(page.getByTestId(`token-${MY_TOKEN.toLowerCase()}`)).toBeVisible();
    // A user-added token is always badged, however ordinary it looks.
    await expect(page.getByTestId(`token-unverified-${MY_TOKEN.toLowerCase()}`)).toBeVisible();
  } finally {
    await context.close();
  }
});

test('🔒 a contract copying a curated symbol is flagged BEFORE it can be added', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    // The cheapest attack on a wallet: deploy a contract that returns "USDT" and get it into
    // someone's list, where it sits beside their real holdings looking identical.
    await stubChain(context, {
      [SPOOF]: { symbol: 'USDT', name: 'Tether USD', decimals: 18 },
    });
    const page = await freshWallet(context, extensionId);

    await page.getByTestId('import-token').click();
    await page.getByTestId('custom-token').fill(SPOOF);
    await page.getByTestId('custom-token-lookup').click();

    const warning = page.getByTestId('spoof-warning');
    await expect(warning).toBeVisible();
    // 🔒 It must name BOTH contracts — the whole point is that the symbol cannot tell them apart.
    await expect(warning).toContainText(CURATED_USDT);
    await expect(warning).toContainText(SPOOF);
    // The user may still proceed, but not without being told what this is.
    await expect(page.getByTestId('custom-token-add')).toHaveText('Add anyway');
  } finally {
    await context.close();
  }
});

test('🔒 an address with no contract is refused with its own message, not a generic one', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await stubChain(context, { [MY_TOKEN]: 'no-contract' });
    const page = await freshWallet(context, extensionId);

    await page.getByTestId('import-token').click();
    await page.getByTestId('custom-token').fill(MY_TOKEN);
    await page.getByTestId('custom-token-lookup').click();

    // A generic "couldn't read that address" throws away a diagnosis the core already made, and
    // leaves the user unable to tell a typo from a wallet address from being offline.
    await expect(page.getByTestId('notice')).toContainText(/no contract at that address/i);
    await expect(page.getByTestId('preview-symbol')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('an imported token can be picked in Send', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await stubChain(context, {
      [MY_TOKEN]: { symbol: 'MYTK', name: 'My Token', decimals: 8 },
    });
    const page = await freshWallet(context, extensionId);

    await page.getByTestId('import-token').click();
    await page.getByTestId('custom-token').fill(MY_TOKEN);
    await page.getByTestId('custom-token-lookup').click();
    await page.getByTestId('custom-token-add').click();
    await expect(page.getByTestId(`token-${MY_TOKEN.toLowerCase()}`)).toBeVisible();

    // The whole point of persisting it: it comes back as a chip without re-pasting the contract.
    await page.getByTestId('goto-send').click();
    await page.getByTestId('asset-MYTK').click();
    await expect(page.getByTestId('send-amount-label')).toContainText('MYTK');
  } finally {
    await context.close();
  }
});
