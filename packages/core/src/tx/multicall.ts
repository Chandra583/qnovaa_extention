/**
 * Multicall3 batching for read-only fan-out (task 1.11.3).
 *
 * WHY: the dashboard reads one `balanceOf` per token, one round-trip each. That was fine at four
 * curated tokens and stops being fine as the list grows — every extra token is another request to
 * a public keyless endpoint, which is both slow and a good way to get rate-limited.
 *
 * 🔒 THIS IS A NORMAL `eth_call`, NOT JSON-RPC BATCHING. `failover.test.ts` asserts the exact
 * request shape the transport sends — one header, `credentials: 'omit'`, `cache: 'no-store'`, and a
 * bare single-object body. Batching at the JSON-RPC layer would change that shape and quietly
 * weaken a privacy assertion; wrapping the calls in a contract call does not.
 */
import { Interface } from 'ethers';
import type { ChainId } from '../chains/registry';
import type { RpcProvider } from '../rpc/provider';

/**
 * Multicall3's canonical deterministic deployment — the SAME address on every chain that has it.
 *
 * Verified 2026-08-18 by `eth_getCode` on all four chains this wallet knows: BSC 56, BSC testnet 97,
 * Ethereum 1 and Polygon 137 all carry identical bytecode here. Kept as a static constant rather
 * than a `ChainConfig` field for the same reason `SIGN_CAPABLE` is: it is a fact about the world,
 * not injected configuration, and the worker-facing registry should not grow a field that only the
 * balance path reads.
 */
export const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11';

/** Chains where {@link MULTICALL3_ADDRESS} was confirmed deployed. */
const MULTICALL3_CHAINS: ReadonlySet<number> = new Set([1, 56, 97, 137]);

/** True iff `chainId` has a Multicall3 deployment we have verified. */
export function hasMulticall3(chainId: ChainId): boolean {
  return MULTICALL3_CHAINS.has(chainId);
}

/**
 * 🔒 Its own Interface, deliberately NOT added to `ERC20`. That constant is documented as "the
 * minimal ERC-20 surface the wallet uses" and `tokens.ts` decodes against it by function name;
 * widening it with an unrelated aggregation ABI would blur what it is for.
 *
 * Exported for the same reason `ERC20` is: `apps/extension` does not depend on `ethers`, so a shell
 * that needs to encode or decode this shape (a test stub, for instance) has to get it from here
 * rather than reaching for a dependency it should not have.
 */
export const MULTICALL3 = new Interface([
  'function aggregate3((address target,bool allowFailure,bytes callData)[] calls) view returns ((bool success,bytes returnData)[] returnData)',
]);

/** One read to batch. `allowFailure` is always true here — see {@link multicall}. */
export interface Call3 {
  readonly target: string;
  readonly callData: string;
}

/**
 * Result of one batched read. `data` is null when the call did not produce usable bytes, for
 * either of the two distinct reasons documented on {@link multicall}.
 */
export interface Call3Result {
  readonly success: boolean;
  readonly data: string | null;
}

/**
 * 🔒 How many calls go in one `eth_call`. Measured at ~225 bytes of calldata per entry, so 50 is
 * ~11 KB — comfortably inside what public nodes accept, while keeping the number of round-trips
 * proportional to a realistic token list rather than to one request per token.
 */
export const MULTICALL_CHUNK = 50;

/** Splits `items` into consecutive chunks of at most `size`. */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Batches `calls` through Multicall3, chunked, preserving input order.
 *
 * 🔒 `allowFailure: true` is not optional. The existing contract is that ONE hostile or broken
 * token is dropped and the rest of the dashboard still renders (`token-balances.ts`); plain
 * `aggregate` reverts the whole batch on any inner failure, which would turn one bad contract into
 * a blank dashboard. `aggregate3` maps onto the existing per-call try/catch exactly.
 *
 * 🔒 A `success` flag is NOT sufficient to trust the bytes, and this was verified against live BSC
 * rather than assumed. Two different failures look different on the wire:
 *
 *   - a real contract whose method reverts  → `success: false`, `returnData: 0x`
 *   - an EOA or self-destructed contract    → `success: TRUE`,  `returnData: 0x`
 *
 * The second is the trap: the EVM treats a call to a codeless address as a trivial success. A
 * handler that gated on `success` alone would hand empty bytes to a decoder, throw, and — if that
 * throw were not isolated — take the whole batch down. So emptiness is checked explicitly, and
 * callers still decode defensively.
 *
 * Throws only if the whole `eth_call` fails, which is the caller's signal to fall back.
 */
export async function multicall(
  rpc: RpcProvider,
  calls: readonly Call3[],
): Promise<Call3Result[]> {
  if (calls.length === 0) {
    return [];
  }
  const out: Call3Result[] = [];
  for (const batch of chunk(calls, MULTICALL_CHUNK)) {
    const data = MULTICALL3.encodeFunctionData('aggregate3', [
      batch.map((c) => ({ target: c.target, allowFailure: true, callData: c.callData })),
    ]);
    const raw = await rpc.call({ to: MULTICALL3_ADDRESS, data });
    // Index-then-cast, matching `decodeRead` in tokens.ts: ethers' `Result` is array-like but
    // does not structurally overlap a tuple type, so destructuring it needs a double assertion.
    const results = MULTICALL3.decodeFunctionResult('aggregate3', raw)[0] as readonly {
      success: boolean;
      returnData: string;
    }[];
    for (const r of results) {
      // 🔒 Empty bytes are unusable no matter what `success` says — see the doc block above.
      const usable = r.success && r.returnData !== '0x' && r.returnData.length > 2;
      out.push({ success: r.success, data: usable ? r.returnData : null });
    }
  }
  return out;
}
