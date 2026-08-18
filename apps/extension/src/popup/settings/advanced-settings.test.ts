/**
 * Advanced settings (phases.md 1.10.1).
 * 🔒 Two invariants: test networks are hidden by default, and nobody can ever be STRANDED on
 * testnet with the selector hidden.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter } from '@qnovaa/core';
import {
  readAdvancedSettings,
  shouldShowNetworkSelector,
  writeAdvancedSettings,
} from './advanced-settings';

function memStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const base: StorageAdapter = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return { storage: { ...base, set: vi.fn(base.set) }, map };
}

const KEY = 'qnovaa.advanced.v1';

describe('advanced settings', () => {
  it('🔒 hides test networks by default', async () => {
    const { storage } = memStorage();
    expect((await readAdvancedSettings(storage)).showTestNetworks).toBe(false);
  });

  it('🔒 reading NEVER writes (webauthn.spec asserts the exact key set)', async () => {
    const { storage, map } = memStorage();
    await readAdvancedSettings(storage);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size).toBe(0);
  });

  it('round-trips an explicit opt-in', async () => {
    const { storage } = memStorage();
    await writeAdvancedSettings(storage, { showTestNetworks: true });
    expect((await readAdvancedSettings(storage)).showTestNetworks).toBe(true);
  });

  it('🔒 anything not positively "true" reads as hidden', async () => {
    for (const raw of ['{bad', 'null', '{}', '{"showTestNetworks":"true"}', '{"showTestNetworks":1}']) {
      const { storage } = memStorage({ [KEY]: raw });
      expect((await readAdvancedSettings(storage)).showTestNetworks, raw).toBe(false);
    }
  });

  describe('selector visibility', () => {
    it('hides the selector on mainnet when the flag is off — the common case', () => {
      expect(shouldShowNetworkSelector({ showTestNetworks: false }, 56)).toBe(false);
    });

    it('🔒 NEVER strands a user on testnet with the selector hidden', () => {
      // Every existing v0.1.2 user is on 97 and none has the flag set. Gating purely on the flag
      // would hide the only way back to mainnet and leave them on worthless coins with no exit.
      expect(shouldShowNetworkSelector({ showTestNetworks: false }, 97)).toBe(true);
    });

    it('shows the selector on mainnet once the user opts in', () => {
      expect(shouldShowNetworkSelector({ showTestNetworks: true }, 56)).toBe(true);
    });
  });
});
