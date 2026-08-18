/**
 * Import flow (phases.md 1.4.3 DONE): "import of a known test mnemonic yields expected
 * address 0". KAT against the well-known Hardhat/ethers reference addresses.
 */
import { describe, expect, it } from 'vitest';
import { importVault, openVaultKeyring } from './manager';
import { ARGON2_TEST } from '../kdf/argon2';
import type { VaultCredential } from './protocol';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
/** BIP-39's canonical 24-word vector (all-zero 256-bit entropy). */
const TEST_MNEMONIC_24 = `${'abandon '.repeat(23)}art`;
const ACCT0_24 = '0xF278cF59F82eDcf871d630F28EcC8056f25C1cdb';
const ACCT0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

const pass = (passphrase: string): VaultCredential => ({ kind: 'pass', passphrase });

describe('importVault', () => {
  it('KAT: the reference mnemonic yields the reference address 0', async () => {
    const { account } = await importVault(TEST_MNEMONIC, 'pw', ARGON2_TEST);
    expect(account.address).toBe(ACCT0);
  });

  it('round-trips: import → seal → open → same address', async () => {
    const { envelope } = await importVault(TEST_MNEMONIC, 'pw', ARGON2_TEST);
    const reopened = await openVaultKeyring(envelope, pass('pw'));
    expect(reopened.account.address).toBe(ACCT0);
  });

  it('an imported vault still gets the mandatory passphrase wrap', async () => {
    const { envelope } = await importVault(TEST_MNEMONIC, 'pw', ARGON2_TEST);
    expect(envelope.wraps.some((w) => w.kind === 'pass')).toBe(true);
  });

  it('tolerates messy input (extra whitespace, mixed case)', async () => {
    const messy = `  ${TEST_MNEMONIC.toUpperCase().replace(/ /g, '   ')}  `;
    const { account } = await importVault(messy, 'pw', ARGON2_TEST);
    expect(account.address).toBe(ACCT0);
  });

  it('🔒 rejects a bad checksum (validated in-worker by ethers)', async () => {
    const bad = Array<string>(12).fill('test').join(' ');
    await expect(importVault(bad, 'pw', ARGON2_TEST)).rejects.toThrow();
  });

  it('🔒 rejects a phrase containing a non-BIP-39 word', async () => {
    const bad = TEST_MNEMONIC.replace('junk', 'zzzznotaword');
    await expect(importVault(bad, 'pw', ARGON2_TEST)).rejects.toThrow();
  });

  it('🔒 refuses to import without a passphrase (wrap invariant holds on this path too)', async () => {
    await expect(importVault(TEST_MNEMONIC, '', ARGON2_TEST)).rejects.toThrow();
  });
});

describe('24-word seeds (ADR-029 / task 1.10.4)', () => {
  it('KAT: a 24-word phrase seals and reopens to its reference address', async () => {
    const { envelope, account } = await importVault(TEST_MNEMONIC_24, 'pw', ARGON2_TEST);
    expect(account.address).toBe(ACCT0_24);
    const reopened = await openVaultKeyring(envelope, pass('pw'));
    expect(reopened.account.address).toBe(ACCT0_24);
  });

  it('🔒 an EXISTING 12-word wallet restores unchanged — it is never migrated', async () => {
    // ADR-029's load-bearing consequence, proved rather than asserted. A 12-word wallet's entropy
    // cannot be raised, so the only honest thing is to leave it exactly as it was. If this ever
    // fails, wallets that predate the 24-word default have been broken by a change they did not
    // ask for and cannot undo.
    const { envelope, account } = await importVault(TEST_MNEMONIC, 'pw', ARGON2_TEST);
    expect(account.address).toBe(ACCT0);
    const reopened = await openVaultKeyring(envelope, pass('pw'));
    expect(reopened.account.address).toBe(ACCT0);
  });

  it('🔒 the VaultEnvelope format is IDENTICAL for 12- and 24-word wallets', async () => {
    // The other ADR-029 consequence: no version bump, no migration. Only the ciphertext length
    // differs, because the sealed JSON holds twelve more words — and length is not format.
    const twelve = await importVault(TEST_MNEMONIC, 'pw', ARGON2_TEST);
    const twentyFour = await importVault(TEST_MNEMONIC_24, 'pw', ARGON2_TEST);

    expect(twentyFour.envelope.v).toBe(twelve.envelope.v);
    expect(Object.keys(twentyFour.envelope).sort()).toEqual(Object.keys(twelve.envelope).sort());
    expect(Object.keys(twentyFour.envelope.kdf).sort()).toEqual(
      Object.keys(twelve.envelope.kdf).sort(),
    );
    expect(twentyFour.envelope.aad.v).toBe(twelve.envelope.aad.v);
    expect(twentyFour.envelope.wraps.map((w) => w.kind).sort()).toEqual(
      twelve.envelope.wraps.map((w) => w.kind).sort(),
    );
    // …and the one thing that legitimately differs.
    expect(twentyFour.envelope.ct.length).toBeGreaterThan(twelve.envelope.ct.length);
  });
});
