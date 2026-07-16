/**
 * Active network selection (phases.md 1.8.5.1).
 * 🔒 Two invariants carry the weight: the default is TESTNET and it fails CLOSED toward testnet,
 * and reading never writes (`e2e/webauthn.spec.ts` asserts the exact at-rest key set).
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter } from '@qnovaa/core';
import { clearNetwork, isMainnet, readNetwork, writeNetwork } from './network';

function memStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const base: StorageAdapter = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return { storage: { ...base, set: vi.fn(base.set), remove: vi.fn(base.remove) }, map };
}

const KEY = 'qnovaa.network.v1';

describe('network selection', () => {
  it('🔒 defaults to TESTNET — mainnet is never a fallback (rules.md §1)', async () => {
    const { storage } = memStorage();
    expect(await readNetwork(storage)).toBe(97);
  });

  it('🔒 reading empty storage NEVER writes (webauthn.spec asserts the exact key set)', async () => {
    const { storage, map } = memStorage();
    await readNetwork(storage);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size, 'reading created a storage key').toBe(0);
  });

  it('round-trips an explicit mainnet choice', async () => {
    const { storage } = memStorage();
    await writeNetwork(storage, 56);
    expect(await readNetwork(storage)).toBe(56);
  });

  it('🔒 FAILS CLOSED toward testnet for anything that is not exactly 56', async () => {
    const junk = [
      '{not json',
      JSON.stringify({ chainId: '56' }), // stringly-typed — a cast would wrongly accept this
      JSON.stringify({ chainId: 1 }),
      JSON.stringify({ chainId: 137 }),
      JSON.stringify({ chainId: true }),
      JSON.stringify({ chainId: null }),
      JSON.stringify({}),
      JSON.stringify({ chainId: 5600 }),
      'null',
    ];
    for (const raw of junk) {
      const { storage } = memStorage({ [KEY]: raw });
      expect(await readNetwork(storage), `"${raw}" must read as testnet`).toBe(97);
    }
  });

  it('🔒 a wipe returns the device to testnet, like a fresh install', async () => {
    const { storage, map } = memStorage();
    await writeNetwork(storage, 56);
    await clearNetwork(storage);
    expect(map.has(KEY)).toBe(false);
    expect(await readNetwork(storage)).toBe(97);
  });

  it('names the chain that moves real money', () => {
    expect(isMainnet(56)).toBe(true);
    expect(isMainnet(97)).toBe(false);
  });
});
