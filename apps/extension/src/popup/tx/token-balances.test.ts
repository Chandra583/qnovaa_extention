/**
 * Dashboard token balances (task 1.6.5).
 *
 * 🔒 The load-bearing tests are the trust ones: a user-added contract cannot shadow a curated
 * record (its decimals decide where the decimal point lands on a transfer), and one hostile or
 * broken token contract cannot take the dashboard down with it.
 */
import { describe, expect, it } from 'vitest';
import { MULTICALL3, MULTICALL3_ADDRESS } from '@qnovaa/core';
import type { CallRequest, RpcProvider, StorageAdapter, TokenInfo } from '@qnovaa/core';
import { fetchTokenBalances, tokensFor, visibleBalances, type TokenBalance } from './token-balances';

function memStorage(seed?: Record<string, string>): StorageAdapter {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
}

const USDT = '0x55d398326f99059fF775485246999027B3197955'; // curated on BSC mainnet
const CUSTOM = '0x1234567890AbcdEF1234567890aBcdef12345678';

function token(address: string, symbol: string, decimals = 18): TokenInfo {
  return { address, symbol, name: symbol, decimals };
}

// 🔒 The Interface comes from core, not from `ethers` — `apps/extension` does not depend on
// ethers, and a test is not a reason to give it one.
const MC = MULTICALL3;

/**
 * A Multicall3-aware stub (1.11.3).
 *
 * ⚠️ REWRITTEN, NOT EXTENDED. The previous stub dispatched on the `to` address and threw for
 * anything unknown. Once `fetchTokenBalances` started batching, every call arrived at the
 * Multicall3 address instead — unknown to that map — so it threw, `fetchTokenBalances` fell back to
 * the per-token path, and the whole suite went on passing while testing the batched path not at
 * all. Green for the wrong reason is worse than red.
 *
 * `supportsMulticall: false` models a node that rejects the batch, so the fallback stays covered
 * deliberately rather than by accident.
 */
function rpc(
  balances: Record<string, bigint>,
  opts: { supportsMulticall?: boolean } = {},
): RpcProvider & { batchCalls: number; singleCalls: number } {
  const supportsMulticall = opts.supportsMulticall ?? true;
  const stub = {
    batchCalls: 0,
    singleCalls: 0,
    chainId: 56 as const,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    getCode: async () => '0xdeadbeef',
    call: async ({ to, data }: CallRequest) => {
      if ((to ?? '').toLowerCase() === MULTICALL3_ADDRESS.toLowerCase()) {
        if (!supportsMulticall) {
          throw new Error('execution reverted');
        }
        stub.batchCalls += 1;
        const inner = MC.decodeFunctionData('aggregate3', data ?? '0x')[0] as readonly {
          target: string;
        }[];
        return MC.encodeFunctionResult('aggregate3', [
          inner.map((c) => {
            const value = balances[c.target.toLowerCase()];
            // 🔒 An unknown contract reverts inside the batch — success:false, empty data — which
            // is exactly how a hostile or self-destructed token behaves on chain.
            return value === undefined
              ? { success: false, returnData: '0x' }
              : { success: true, returnData: `0x${value.toString(16).padStart(64, '0')}` };
          }),
        ]);
      }
      stub.singleCalls += 1;
      const value = balances[(to ?? '').toLowerCase()];
      if (value === undefined) {
        throw new Error('execution reverted');
      }
      return `0x${value.toString(16).padStart(64, '0')}`;
    },
    estimateGas: async () => 21_000n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
  return stub;
}

const OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TOKENS_KEY = 'qnovaa.tokens.v1';

describe('tokensFor', () => {
  it('lists the curated set for BSC mainnet', async () => {
    const list = await tokensFor(memStorage(), 56);
    expect(list.map((t) => t.token.symbol)).toContain('USDT');
    expect(list.every((t) => !t.userAdded)).toBe(true);
  });

  it('testnet has no curated tokens — only what the user added by address', async () => {
    // 🔒 rules.md: no invented addresses. Chain 97's curated list is empty by design.
    expect(await tokensFor(memStorage(), 97)).toEqual([]);
  });

  it('appends user-added tokens, flagged as such', async () => {
    const storage = memStorage({
      [TOKENS_KEY]: JSON.stringify({ '97': [token(CUSTOM, 'TEST', 8)] }),
    });
    const list = await tokensFor(storage, 97);
    expect(list).toHaveLength(1);
    expect(list[0]?.userAdded).toBe(true);
    expect(list[0]?.token.decimals).toBe(8);
  });

  it('🔒 a user entry CANNOT shadow a curated contract — curated decimals win', async () => {
    // The attack: re-add USDT's real address claiming 6 decimals. If the user record won, a
    // 18-decimal balance would render a trillion times too large — and the Send flow reads the
    // same record to decide where the decimal point goes.
    const storage = memStorage({
      [TOKENS_KEY]: JSON.stringify({ '56': [token(USDT, 'USDT', 6)] }),
    });
    const list = await tokensFor(storage, 56);
    const usdt = list.filter((t) => t.token.address.toLowerCase() === USDT.toLowerCase());

    expect(usdt).toHaveLength(1); // not duplicated
    expect(usdt[0]?.token.decimals).toBe(18); // curated value
    expect(usdt[0]?.userAdded).toBe(false);
  });
});

describe('fetchTokenBalances', () => {
  it('reads balanceOf for each token', async () => {
    const provider = rpc({ [USDT.toLowerCase()]: 5_000_000_000_000_000_000n });
    const out = await fetchTokenBalances(provider, [{ token: token(USDT, 'USDT'), userAdded: false }], OWNER);
    expect(out).toEqual([{ token: token(USDT, 'USDT'), raw: '5000000000000000000', userAdded: false }]);
  });

  it('🔒 ONE hostile/broken contract cannot blank the dashboard — it is dropped, others survive', async () => {
    const provider = rpc({ [USDT.toLowerCase()]: 1n }); // CUSTOM reverts inside the batch
    const out = await fetchTokenBalances(
      provider,
      [
        { token: token(CUSTOM, 'EVIL'), userAdded: true },
        { token: token(USDT, 'USDT'), userAdded: false },
      ],
      OWNER,
    );
    expect(out.map((b) => b.token.symbol)).toEqual(['USDT']);
    // …and it survived via the BATCH, not by silently falling back.
    expect(provider.batchCalls).toBe(1);
    expect(provider.singleCalls).toBe(0);
  });

  it('batches many tokens into ONE round-trip instead of one per token', async () => {
    const provider = rpc({
      [USDT.toLowerCase()]: 1n,
      [CUSTOM.toLowerCase()]: 2n,
    });
    const out = await fetchTokenBalances(
      provider,
      [
        { token: token(USDT, 'USDT'), userAdded: false },
        { token: token(CUSTOM, 'MINE'), userAdded: true },
      ],
      OWNER,
    );
    expect(out).toHaveLength(2);
    expect(provider.batchCalls, 'should be a single aggregate3 call').toBe(1);
    expect(provider.singleCalls, 'no per-token calls should be made').toBe(0);
  });

  it('🔒 falls back to per-token reads when the batch itself fails — slower, never empty', async () => {
    // A chain without Multicall3, a node that rejects the larger call, or an endpoint having a bad
    // day must degrade to slower. An empty dashboard reads to a user as "my funds are gone".
    const provider = rpc({ [USDT.toLowerCase()]: 42n }, { supportsMulticall: false });
    const out = await fetchTokenBalances(
      provider,
      [{ token: token(USDT, 'USDT'), userAdded: false }],
      OWNER,
    );
    expect(out.map((b) => b.raw)).toEqual(['42']);
    expect(provider.batchCalls).toBe(0);
    expect(provider.singleCalls, 'fell back to the per-token path').toBe(1);
  });

  it('makes no request at all for an empty token list', async () => {
    const provider = rpc({});
    expect(await fetchTokenBalances(provider, [], OWNER)).toEqual([]);
    expect(provider.batchCalls + provider.singleCalls).toBe(0);
  });
});

describe('visibleBalances', () => {
  const row = (symbol: string, raw: string, userAdded: boolean): TokenBalance => ({
    token: token(CUSTOM, symbol),
    raw,
    userAdded,
  });

  it('hides curated tokens at zero — otherwise every BSC user opens to four lines of "0.0"', () => {
    expect(visibleBalances([row('USDT', '0', false)])).toEqual([]);
  });

  it('shows curated tokens with a balance', () => {
    expect(visibleBalances([row('USDT', '1', false)])).toHaveLength(1);
  });

  it('🔒 ALWAYS shows a user-added token, even at zero — hiding it reads as the wallet losing it', () => {
    expect(visibleBalances([row('TEST', '0', true)])).toHaveLength(1);
  });
});
