/**
 * Active network selection (phases.md 1.8.5.1; default reversed by ADR-027, 1.10.1).
 *
 * 🔒 Three invariants carry the weight now: a FRESH install lands on mainnet, an EXISTING wallet is
 * never silently moved onto mainnet by an unreadable preference, and reading never writes
 * (`e2e/webauthn.spec.ts` asserts the exact at-rest key set).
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
const VAULT = 'qnovaa.vault.envelope.v1';
const META = 'qnovaa.vault.meta.v1';
/** Opaque stand-in: the era read checks envelope PRESENCE only and never parses it. */
const SOME_ENVELOPE = '{"v":1,"ct":"…"}';
/** What `commit()` writes under this build — the wallet was set up on the mainnet default. */
const META_V2 = JSON.stringify({ backupVerified: true, netEra: 'v2' });
/** What a v0.1.2 wallet's meta looks like: no era field, because the field did not exist. */
const META_LEGACY = JSON.stringify({ backupVerified: true });

describe('network selection', () => {
  it('🔒 a FRESH install lands on mainnet (ADR-027)', async () => {
    const { storage } = memStorage();
    expect(await readNetwork(storage)).toBe(56);
  });

  it('🔒 an EXISTING v0.1.2 wallet with no preference stays on TESTNET — never silently moved', async () => {
    // The v0.1.2 user: installed under the testnet default, never touched the toggle, so no key was
    // ever written. Resolving this to mainnet would move them onto real money without asking.
    const { storage } = memStorage({ [VAULT]: SOME_ENVELOPE, [META]: META_LEGACY });
    expect(await readNetwork(storage)).toBe(97);
  });

  /**
   * 🔒 THE REGRESSION TEST FOR THE BUG THAT MADE ADR-027 A NO-OP.
   *
   * The first 1.10.1 implementation asked "does a vault exist?". Onboarding writes the envelope
   * BEFORE the wallet screen reads the network, so a user who finished onboarding seconds ago was
   * indistinguishable from a v0.1.2 upgrade and got the testnet fallback — every user did, and the
   * feature shipped with no observable effect. The old suite passed anyway because its
   * "fresh install" case tested EMPTY storage, a state the wallet screen never renders in.
   *
   * This is that missing case: a wallet that exists AND was set up under this build.
   */
  it('🔒 a wallet CREATED under v0.2 lands on mainnet even though its vault exists', async () => {
    const { storage } = memStorage({ [VAULT]: SOME_ENVELOPE, [META]: META_V2 });
    expect(await readNetwork(storage)).toBe(56);
  });

  it('a vault whose meta is MISSING or corrupt reads as legacy — fails toward the safe chain', async () => {
    const noMeta = memStorage({ [VAULT]: SOME_ENVELOPE });
    expect(await readNetwork(noMeta.storage)).toBe(97);
    const corrupt = memStorage({ [VAULT]: SOME_ENVELOPE, [META]: '{not json' });
    expect(await readNetwork(corrupt.storage)).toBe(97);
    // 🔒 An era value this build does not understand is NOT trusted into mainnet.
    const future = memStorage({ [VAULT]: SOME_ENVELOPE, [META]: JSON.stringify({ netEra: 'v9' }) });
    expect(await readNetwork(future.storage)).toBe(97);
  });

  it('🔒 reading empty storage NEVER writes (webauthn.spec asserts the exact key set)', async () => {
    const { storage, map } = memStorage();
    await readNetwork(storage);
    expect(storage.set).not.toHaveBeenCalled();
    expect(map.size, 'reading created a storage key').toBe(0);
  });

  it('round-trips an explicit choice in both directions', async () => {
    const { storage } = memStorage();
    await writeNetwork(storage, 56);
    expect(await readNetwork(storage)).toBe(56);
    await writeNetwork(storage, 97);
    expect(await readNetwork(storage)).toBe(97);
  });

  it('honours an explicit testnet choice even on a profile with no vault yet', async () => {
    // Onboarding writes the choice before the envelope is committed (the backup quiz gates it).
    const { storage } = memStorage({ [KEY]: JSON.stringify({ chainId: 97 }) });
    expect(await readNetwork(storage)).toBe(97);
  });

  const JUNK = [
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

  it('🔒 a CORRUPT preference on an existing wallet resolves to TESTNET, not mainnet', async () => {
    // ⚠️ This is the test that would have caught a naive flip of the constant. The old module
    // failed closed toward testnet; changing only DEFAULT_NETWORK inverts that into failing OPEN,
    // so a corrupted blob would land a practising user on mainnet and their next "practice" send
    // would spend real BNB. Unreadable must never resolve toward real money.
    for (const raw of JUNK) {
      const { storage } = memStorage({ [KEY]: raw, [VAULT]: SOME_ENVELOPE });
      expect(await readNetwork(storage), `"${raw}" must read as testnet`).toBe(97);
    }
  });

  it('a corrupt preference on a fresh profile resolves to the fresh-install default', async () => {
    for (const raw of JUNK) {
      const { storage } = memStorage({ [KEY]: raw });
      expect(await readNetwork(storage), `"${raw}" on a fresh profile`).toBe(56);
    }
  });

  it('🔒 a wipe returns the device to the fresh-install path', async () => {
    // A wipe removes the vault too, so there is no existing user left to protect — mainnet is
    // correct here for the same reason it is correct on a brand-new profile.
    const { storage, map } = memStorage();
    await writeNetwork(storage, 97);
    await clearNetwork(storage);
    expect(map.has(KEY)).toBe(false);
    expect(await readNetwork(storage)).toBe(56);
  });

  it('names the chain that moves real money', () => {
    expect(isMainnet(56)).toBe(true);
    expect(isMainnet(97)).toBe(false);
  });
});
