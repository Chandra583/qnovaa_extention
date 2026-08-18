
/**
 * Multi-chain balance service (phases.md 1.6.2).
 * Cache-first reads, and 🔒 a transient RPC failure keeps the last-known value (never blanks the
 * dashboard). Plus the 1.6.4 read-only control: signing is refused for ETH/Polygon.
 */
import { describe, expect, it } from 'vitest';
import { isSignCapable, type ChainId, type RpcProvider, type StorageAdapter } from '@qnovaa/core';
import { cachedBalances, refreshBalances } from './balances';

function memStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
}

const ADDR = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const CHAINS: ChainId[] = [97, 1, 137];

function providerWith(balances: Partial<Record<ChainId, bigint | Error>>) {
  return (chainId: ChainId): RpcProvider => ({
    chainId,
    getBalance: async () => {
      const v = balances[chainId];
      if (v instanceof Error) throw v;
      return v ?? 0n;
    },
    getTransactionCount: async () => 0,
    call: async () => '0x',
    getCode: async () => '0xdeadbeef',
    estimateGas: async () => 0n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  });
}

describe('balance service', () => {
  it('fetches native balances across chains and caches them', async () => {
    const storage = memStorage();
    const res = await refreshBalances(
      storage,
      providerWith({ 97: 5n, 1: 10n, 137: 0n }),
      ADDR,
      CHAINS,
      1000,
    );
    expect(res.map((b) => [b.chainId, b.wei])).toEqual([
      [97, '5'],
      [1, '10'],
      [137, '0'],
    ]);
    // cached copy is now available instantly
    const cached = await cachedBalances(storage, ADDR, CHAINS);
    expect(cached.find((b) => b.chainId === 1)?.wei).toBe('10');
  });

  it('🔒 keeps the last-known balance when a chain RPC fails (no blank dashboard)', async () => {
    const storage = memStorage();
    await refreshBalances(storage, providerWith({ 1: 42n }), ADDR, [1], 1000);
    // now ETH RPC is down — the refresh must retain 42, not zero it
    const res = await refreshBalances(storage, providerWith({ 1: new Error('rpc down') }), ADDR, [1], 2000);
    expect(res[0]?.wei).toBe('42');
  });

  it('returns placeholders (fetchedAt null) for a never-seen address', async () => {
    const cached = await cachedBalances(memStorage(), ADDR, CHAINS);
    expect(cached.every((b) => b.fetchedAt === null && b.wei === '0')).toBe(true);
  });
});

describe('🔒 1.6.4 read-only chains', () => {
  it('signing is permitted ONLY on BSC — ETH (1) and Polygon (137) are refused', () => {
    expect(isSignCapable(56)).toBe(true);
    expect(isSignCapable(97)).toBe(true);
    expect(isSignCapable(1)).toBe(false);
    expect(isSignCapable(137)).toBe(false);
  });
});
