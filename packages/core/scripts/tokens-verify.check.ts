/**
 * `pnpm tokens:verify` — re-reads every curated token address FROM CHAIN and asserts the registry
 * matches reality. Founder-runnable; hits the network on purpose.
 *
 * 🔒 WHY THIS EXISTS AND WHY IT IS NOT IN `pnpm test`. A wrong curated address is a fund-loss bug,
 * and it is the one class of bug unit tests structurally cannot catch: a typo'd address is still a
 * syntactically valid EIP-55 string, and a mocked RPC returns whatever the mock was told to return,
 * so a test suite will happily confirm a lie. The only authority on what lives at an address is the
 * chain. That means real network calls — which must never gate CI, because a public RPC being slow
 * is not a reason to fail a build. `vitest.config.ts` includes only `src/**\/*.test.ts`, so this
 * file sits outside the default run by construction rather than by a flag someone can forget.
 *
 * Per entry: EIP-55 exact as written, `getCode` non-empty, and `symbol()`/`decimals()` equal to the
 * registry EXACTLY. Symbol equality is strict on purpose — Polygon's Tether contract really does
 * report `USDT0`, and a registry that quietly said `USDT` would assert something the chain does not.
 */
import { Interface, getAddress } from 'ethers';
import { describe, expect, it } from 'vitest';
import { CURATED_TOKENS } from '../src/tx/tokens';
import type { ChainId } from '../src/chains/registry';

/** Public keyless endpoints — the same hosts the extension already uses, so no new egress. */
const RPC: Readonly<Record<ChainId, string>> = {
  56: 'https://bsc-dataseed.bnbchain.org',
  97: 'https://bsc-testnet-rpc.publicnode.com',
  1: 'https://ethereum-rpc.publicnode.com',
  137: 'https://polygon-bor-rpc.publicnode.com',
};

const ERC20_READ = new Interface([
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);

/** A public node can be slow; this is a correctness check, not a latency benchmark. */
const NETWORK_TIMEOUT_MS = 30_000;

async function rpc(url: string, method: string, params: readonly unknown[]): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: string; error?: { message: string } };
  if (json.error) {
    throw new Error(`${method}: ${json.error.message}`);
  }
  return json.result ?? '0x';
}

for (const [rawChainId, tokens] of Object.entries(CURATED_TOKENS)) {
  if (tokens.length === 0) {
    continue;
  }
  const chainId = Number(rawChainId) as ChainId;
  const url = RPC[chainId];

  describe(`chain ${String(chainId)}`, () => {
    for (const token of tokens) {
      it(
        `🔒 ${token.symbol} ${token.address} matches chain`,
        async () => {
          // 🔒 Checksum first, offline. A tampered address fails here before the network is asked
          // anything, and getAddress throws on bad EIP-55 rather than silently normalising it.
          expect(getAddress(token.address), 'not EIP-55 checksummed as written').toBe(token.address);

          const code = await rpc(url, 'eth_getCode', [token.address, 'latest']);
          expect(code.length, 'NO CONTRACT at this address').toBeGreaterThan(4);

          const [symbol] = ERC20_READ.decodeFunctionResult(
            'symbol',
            await rpc(url, 'eth_call', [
              { to: token.address, data: ERC20_READ.encodeFunctionData('symbol', []) },
              'latest',
            ]),
          ) as [string];
          const [decimals] = ERC20_READ.decodeFunctionResult(
            'decimals',
            await rpc(url, 'eth_call', [
              { to: token.address, data: ERC20_READ.encodeFunctionData('decimals', []) },
              'latest',
            ]),
          ) as [bigint];

          expect(symbol, 'registry symbol disagrees with chain').toBe(token.symbol);
          // 🔒 Decimals decide where the decimal point lands on a transfer. Assuming 18 for a
          // 6-decimal token overstates a balance a trillionfold.
          expect(Number(decimals), 'registry decimals disagree with chain').toBe(token.decimals);
        },
        NETWORK_TIMEOUT_MS,
      );
    }
  });
}
