/**
 * Keyring KAT (phases.md 1.2 DONE): the well-known test mnemonic must derive the
 * exact reference addresses (same as MetaMask/ethers/Hardhat), and a signature must
 * recover to the signing account. 🔒 Test secrets use the standard test mnemonic ONLY.
 */
import { describe, expect, it } from 'vitest';
import { getBytes, hexlify, id, recoverAddress } from 'ethers';
import { Keyring } from './keyring';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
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

  it('generates a valid 12-word phrase that re-imports to the same address', () => {
    const kr = Keyring.generate();
    expect(kr.phrase.split(' ')).toHaveLength(12);
    const addr = kr.deriveAccount(0).address;
    expect(Keyring.import(kr.phrase).deriveAccount(0).address).toBe(addr);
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
