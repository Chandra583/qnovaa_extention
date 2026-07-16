/**
 * Incoming-history settings (phases.md 1.5.7.1).
 * 🔒 The load-bearing test here is that READING NEVER WRITES — `e2e/webauthn.spec.ts` asserts the
 * exact storage key set after onboarding, and a lazy default-persist would break it.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter } from '@qnovaa/core';
import {
  clearHistorySettings,
  isHistoryConfigured,
  readHistorySettings,
  writeHistorySettings,
} from './history-settings';

function memStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const storage: StorageAdapter = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return {
    storage: { ...storage, set: vi.fn(storage.set), remove: vi.fn(storage.remove) },
    map,
  };
}

const KEY = 'qnovaa.history.settings.v1';

describe('history settings', () => {
  it('🔒 defaults to OFF with no key — the default must be the private one', async () => {
    const { storage } = memStorage();
    expect(await readHistorySettings(storage)).toEqual({ enabled: false, apiKey: '' });
  });

  it('🔒 reading empty storage NEVER writes (webauthn.spec asserts the exact key set)', async () => {
    const { storage, map } = memStorage();
    await readHistorySettings(storage);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size, 'reading created a storage key').toBe(0);
  });

  it('🔒 a corrupt blob fails CLOSED — a parse bug costs a feature, never privacy', async () => {
    const { storage } = memStorage({ [KEY]: '{not json' });
    expect(await readHistorySettings(storage)).toEqual({ enabled: false, apiKey: '' });
  });

  it('🔒 a truthy-but-wrong enabled value does not turn the feature on', async () => {
    const { storage } = memStorage({ [KEY]: JSON.stringify({ enabled: 'yes', apiKey: 7 }) });
    expect(await readHistorySettings(storage)).toEqual({ enabled: false, apiKey: '' });
  });

  it('round-trips', async () => {
    const { storage } = memStorage();
    await writeHistorySettings(storage, { enabled: true, apiKey: 'ABC123' });
    expect(await readHistorySettings(storage)).toEqual({ enabled: true, apiKey: 'ABC123' });
  });

  it('🔒 clear removes the key — a wiped device keeps no token linking to an Etherscan account', async () => {
    const { storage, map } = memStorage();
    await writeHistorySettings(storage, { enabled: true, apiKey: 'ABC123' });
    await clearHistorySettings(storage);
    expect(map.has(KEY)).toBe(false);
    expect(await readHistorySettings(storage)).toEqual({ enabled: false, apiKey: '' });
  });

  it('🔒 enabled with no key is NOT configured — it must prompt, never request', () => {
    expect(isHistoryConfigured({ enabled: true, apiKey: '' })).toBe(false);
    expect(isHistoryConfigured({ enabled: false, apiKey: 'ABC123' })).toBe(false);
    expect(isHistoryConfigured({ enabled: true, apiKey: 'ABC123' })).toBe(true);
  });
});
