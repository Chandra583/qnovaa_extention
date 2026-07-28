/**
 * Fiat display settings (phases.md 1.6.3 / FR-3.3).
 *
 * 🔒 Two contracts: it defaults OFF (three separate docs say so, because a price call leaks which
 * assets a user holds), and READING NEVER WRITES — `e2e/webauthn.spec.ts` asserts the exact storage
 * key set after onboarding, so a lazy default-persist would fail it.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter } from '@qnovaa/core';
import { clearFiatSettings, readFiatSettings, writeFiatSettings } from './fiat-settings';

function memStorage(seed?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  const base: StorageAdapter = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return { storage: { ...base, set: vi.fn(base.set) }, map };
}

const KEY = 'qnovaa.fiat.settings.v1';

describe('fiat settings', () => {
  it('🔒 defaults to OFF — a fresh install makes no price request at all', async () => {
    const { storage } = memStorage();
    expect(await readFiatSettings(storage)).toEqual({ enabled: false });
  });

  it('🔒 reading empty storage NEVER writes (webauthn.spec asserts the exact key set)', async () => {
    const { storage, map } = memStorage();
    await readFiatSettings(storage);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size, 'reading created a storage key').toBe(0);
  });

  it('round-trips an explicit opt-in', async () => {
    const { storage } = memStorage();
    await writeFiatSettings(storage, { enabled: true });
    expect(await readFiatSettings(storage)).toEqual({ enabled: true });
  });

  it('🔒 a corrupt blob reads as OFF — a parse bug must cost the feature, never privacy', async () => {
    const { storage } = memStorage({ [KEY]: 'not json {{{' });
    expect(await readFiatSettings(storage)).toEqual({ enabled: false });
  });

  it('🔒 only a literal `true` counts as on — an unknown shape reads as off', async () => {
    // A blob written by some future version must not accidentally enable a network call.
    for (const blob of ['{"enabled":"yes"}', '{"enabled":1}', '{}', '{"mode":"usd"}']) {
      const { storage } = memStorage({ [KEY]: blob });
      expect((await readFiatSettings(storage)).enabled, `${blob} enabled fiat`).toBe(false);
    }
  });

  it('🔒 clearing on wipe returns the device to the off default', async () => {
    const { storage, map } = memStorage();
    await writeFiatSettings(storage, { enabled: true });
    await clearFiatSettings(storage);

    expect(await readFiatSettings(storage)).toEqual({ enabled: false });
    expect(map.has(KEY), 'the key survived a wipe').toBe(false);
  });
});
