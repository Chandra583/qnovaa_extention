/**
 * Dashboard token balances (task 1.6.5).
 *
 * 🔒 The load-bearing tests are the trust ones: a user-added contract cannot shadow a curated
 * record (its decimals decide where the decimal point lands on a transfer), and one hostile or
 * broken token contract cannot take the dashboard down with it.
 */
import { describe, expect, it } from 'vitest';
import type { RpcProvider, StorageAdapter, TokenInfo } from '@qnovaa/core';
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

function rpc(balances: Record<string, bigint>): RpcProvider {
  return {
    chainId: 56,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    // `tokenBalance` ABI-encodes balanceOf; we answer from the `to` address, and throw for
    // anything not in the map to model a reverting/hostile contract.
    call: async ({ to }) => {
      const value = balances[(to ?? '').toLowerCase()];
      if (value === undefined) {
        throw new Error('execution reverted');
      }
      return `0x${value.toString(16).padStart(64, '0')}`;
    },
    getCode: async () => '0xdeadbeef',
    estimateGas: async () => 21_000n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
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
    const provider = rpc({ [USDT.toLowerCase()]: 1n }); // CUSTOM reverts
    const out = await fetchTokenBalances(
      provider,
      [
        { token: token(CUSTOM, 'EVIL'), userAdded: true },
        { token: token(USDT, 'USDT'), userAdded: false },
      ],
      OWNER,
    );
    expect(out.map((b) => b.token.symbol)).toEqual(['USDT']);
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
