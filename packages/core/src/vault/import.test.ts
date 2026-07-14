/**
 * Import flow (phases.md 1.4.3 DONE): "import of a known test mnemonic yields expected
 * address 0". KAT against the well-known Hardhat/ethers reference addresses.
 */
import { describe, expect, it } from 'vitest';
import { importVault, openVaultKeyring } from './manager';
import { ARGON2_TEST } from '../kdf/argon2';
import type { VaultCredential } from './protocol';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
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
