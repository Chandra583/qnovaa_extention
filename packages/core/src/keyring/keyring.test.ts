/**
 * Keyring KAT (phases.md 1.2 DONE): the well-known test mnemonic must derive the
 * exact reference addresses (same as MetaMask/ethers/Hardhat), and a signature must
 * recover to the signing account. 🔒 Test secrets use the standard test mnemonic ONLY.
 */
import { describe, expect, it } from 'vitest';
import { getBytes, hexlify, id, recoverAddress } from 'ethers';
import { Keyring } from './keyring';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
/**
 * BIP-39's canonical 24-word vector — all-zero 256-bit entropy. The 24-word analogue of
 * `test…junk`, and unmistakably not a real wallet (rules.md §2: never a realistic fresh mnemonic).
 */
const TEST_MNEMONIC_24 = `${'abandon '.repeat(23)}art`;
const ACCT0_24 = '0xF278cF59F82eDcf871d630F28EcC8056f25C1cdb';
const ACCT0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ACCT1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

describe('Keyring KAT', () => {
  it('derives reference addresses from the test mnemonic', () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    expect(kr.deriveAccount(0).address).toBe(ACCT0);
    expect(kr.deriveAccount(1).address).toBe(ACCT1);
  });

  it('tags each account with the ECDSA descriptor [v1, 0x00, 0, 0]', () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    expect([...kr.deriveAccount(0).descriptor]).toEqual([1, 0, 0, 0]);
  });

  it('rejects an invalid mnemonic (checksum)', () => {
    expect(() => Keyring.import('not a valid mnemonic phrase at all really nope zzz')).toThrow();
  });

  it('🔒 generates a 24-word phrase BY DEFAULT (ADR-029) that re-imports to the same address', () => {
    // 🔒 The seed is the entropy ceiling for every key this wallet will ever derive, and it is
    // fixed at creation — a one-way door. If this ever reads 12 again, new wallets are being
    // capped at half the entropy they could have had, permanently and silently.
    const kr = Keyring.generate();
    expect(kr.phrase.split(' ')).toHaveLength(24);
    const addr = kr.deriveAccount(0).address;
    expect(Keyring.import(kr.phrase).deriveAccount(0).address).toBe(addr);
  });

  it('still generates a valid 12-word phrase when 128 is asked for explicitly', () => {
    // Kept rather than deleted: the lower-entropy path must stay exercised so it cannot rot, even
    // though no caller uses it and there is deliberately no UI to reach it.
    const kr = Keyring.generate(128);
    expect(kr.phrase.split(' ')).toHaveLength(12);
    expect(Keyring.import(kr.phrase).deriveAccount(0).address).toBe(kr.deriveAccount(0).address);
  });

  it('KAT: the 24-word reference vector derives its reference address', () => {
    expect(Keyring.import(TEST_MNEMONIC_24).deriveAccount(0).address).toBe(ACCT0_24);
  });

  it('🔒 a 12-word phrase still imports and derives exactly as before', () => {
    // The regression that matters most: every wallet created before ADR-029 is 12 words, and
    // their entropy cannot be raised. If import ever narrows to 24, those users are locked out.
    expect(Keyring.import(TEST_MNEMONIC).deriveAccount(0).address).toBe(ACCT0);
  });

  it('signs a digest that recovers to the account address (length-1 bundle)', async () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    const digest = getBytes(id('qnovaa'));
    const bundle = await kr.signerFor(0).sign({ accountIndex: 0, digest });
    expect(bundle).toHaveLength(1);
    const [first] = bundle;
    if (!first) {
      throw new Error('empty signature bundle');
    }
    expect(first.scheme).toBe(0x00);
    expect(recoverAddress(digest, hexlify(first.bytes))).toBe(ACCT0);
  });
});
