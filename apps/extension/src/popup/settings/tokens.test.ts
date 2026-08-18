/**
 * Persisted per-chain token list.
 * 🔒 Three invariants carry the weight: reading never writes, reading VALIDATES every entry (a
 * stored address decides where funds go), and it fails CLOSED to an empty list on anything corrupt.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter, TokenInfo } from '@qnovaa/core';
import { addToken, clearTokens, readTokens, removeToken } from './tokens';

function memStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const base: StorageAdapter = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return { storage: { ...base, set: vi.fn(base.set), remove: vi.fn(base.remove) }, map };
}

const KEY = 'qnovaa.tokens.v1';

// A real checksummed BSC address (USDT on mainnet) — a valid EIP-55 string the parser must accept.
const USDT: TokenInfo = {
  address: '0x55d398326f99059fF775485246999027B3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};
const USDC: TokenInfo = {
  address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 18,
};

describe('persisted token list', () => {
  it('an absent store reads as an empty list — a fresh wallet has no custom tokens', async () => {
    const { storage } = memStorage();
    expect(await readTokens(storage, 97)).toEqual([]);
  });

  it('🔒 reading empty storage NEVER writes (the exact at-rest key set is asserted elsewhere)', async () => {
    const { storage, map } = memStorage();
    await readTokens(storage, 97);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size, 'reading created a storage key').toBe(0);
  });

  it('round-trips an added token as a persisted chip', async () => {
    const { storage } = memStorage();
    await addToken(storage, 97, USDT);
    expect(await readTokens(storage, 97)).toEqual([USDT]);
  });

  it('keeps token lists PER CHAIN — a testnet token never leaks onto mainnet', async () => {
    const { storage } = memStorage();
    await addToken(storage, 97, USDT);
    await addToken(storage, 56, USDC);
    expect(await readTokens(storage, 97)).toEqual([USDT]);
    expect(await readTokens(storage, 56)).toEqual([USDC]);
  });

  it('is idempotent — re-adding the same address (any case) does not duplicate', async () => {
    const { storage } = memStorage();
    await addToken(storage, 97, USDT);
    await addToken(storage, 97, { ...USDT, address: USDT.address.toLowerCase() });
    expect(await readTokens(storage, 97)).toHaveLength(1);
  });

  it('🔒 FAILS CLOSED to an empty list for a corrupt blob — a parse bug costs a feature, not funds', async () => {
    for (const raw of ['{not json', 'null', '42', '"a string"', JSON.stringify([1, 2, 3])]) {
      const { storage } = memStorage({ [KEY]: raw });
      expect(await readTokens(storage, 97), `"${raw}" must read as empty`).toEqual([]);
    }
  });

  it('🔒 DROPS a tampered/malformed entry rather than surfacing it as a selectable chip', async () => {
    const store = {
      '97': [
        USDT, // valid — survives
        { ...USDT, address: '0xnot-an-address' }, // bad checksum → dropped
        { ...USDT, address: '0x1234567890123456789012345678901234567890', decimals: 99 }, // bad decimals → dropped
        { ...USDT, address: '0x1234567890123456789012345678901234567890', symbol: '' }, // no symbol → dropped
        { ...USDT, address: '0x1234567890123456789012345678901234567890', decimals: '18' }, // wrong type → dropped
        'not-an-object', // → dropped
      ],
    };
    const { storage } = memStorage({ [KEY]: JSON.stringify(store) });
    const tokens = await readTokens(storage, 97);
    expect(tokens).toEqual([USDT]);
  });

  it('🔒 a bad entry on one chain does not blank a good entry on another', async () => {
    const store = { '97': ['garbage'], '56': [USDC] };
    const { storage } = memStorage({ [KEY]: JSON.stringify(store) });
    expect(await readTokens(storage, 97)).toEqual([]);
    expect(await readTokens(storage, 56)).toEqual([USDC]);
  });

  it('🔒 a wipe removes the whole store — no residue of the previous holder', async () => {
    const { storage, map } = memStorage();
    await addToken(storage, 97, USDT);
    await addToken(storage, 56, USDC);
    await clearTokens(storage);
    expect(map.has(KEY)).toBe(false);
    expect(await readTokens(storage, 97)).toEqual([]);
    expect(await readTokens(storage, 56)).toEqual([]);
  });
});

describe('removeToken (1.11.2)', () => {
  const A: TokenInfo = {
    address: '0x55d398326f99059fF775485246999027B3197955',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 18,
  };
  const B: TokenInfo = {
    address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 18,
  };

  it('🔒 un-imports a token — wiping the wallet must not be the only escape', async () => {
    // Without a single-token delete, the only way out of a scam token sitting next to real
    // holdings was clearTokens (all chains) or a full wipe. Neither is a remedy.
    const { storage } = memStorage();
    await addToken(storage, 56, A);
    await addToken(storage, 56, B);
    await removeToken(storage, 56, A.address);
    expect((await readTokens(storage, 56)).map((t) => t.symbol)).toEqual(['USDC']);
  });

  it('matches case-insensitively — the stored form is checksummed', async () => {
    const { storage } = memStorage();
    await addToken(storage, 56, A);
    await removeToken(storage, 56, A.address.toLowerCase());
    expect(await readTokens(storage, 56)).toEqual([]);
  });

  it('is idempotent — removing something absent is a no-op, so a double-tap cannot fail', async () => {
    const { storage } = memStorage();
    await addToken(storage, 56, A);
    await removeToken(storage, 56, B.address);
    await removeToken(storage, 56, A.address);
    await removeToken(storage, 56, A.address);
    expect(await readTokens(storage, 56)).toEqual([]);
  });

  it('🔒 does not touch another chain\'s list', async () => {
    const { storage } = memStorage();
    await addToken(storage, 56, A);
    await addToken(storage, 97, A);
    await removeToken(storage, 56, A.address);
    expect(await readTokens(storage, 56)).toEqual([]);
    expect((await readTokens(storage, 97)).map((t) => t.symbol)).toEqual(['USDT']);
  });

  it('🔒 never writes when there is no store at all', async () => {
    const { storage, map } = memStorage();
    await removeToken(storage, 56, A.address);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size).toBe(0);
  });
});
