/**
 * PQ Lab — the testnet-only hybrid signing demonstration (ADR-022, phases.md 1.9.5).
 *
 * 🔒 The load-bearing tests are the NEGATIVE and INVARIANT ones: the bundle really is length 2
 * (otherwise "hybrid" is a word, not a demonstration), the ML-DSA key is DERIVED rather than
 * reusing the secp256k1 private key (the fund-loss trap — see keyring.test.ts), and the result
 * carries no address (a PQ deposit target must be unrepresentable, not merely unrendered).
 */
import { describe, expect, it } from 'vitest';
import { HDNodeWallet, Mnemonic, getBytes } from 'ethers';
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import { PQ_LAB_CHAIN_ID, runPqLab } from './pqlab';
import { Keyring } from '../keyring/keyring';
import { SchemeByte } from '../descriptor/descriptor';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
/** Fixed inputs so the whole run is a KAT rather than a smoke test. */
const FIXED_MS = Date.UTC(2026, 6, 31, 12, 0, 0);
const FIXED_NONCE = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

const ECDSA_SIG_BYTES = 65;
const MLDSA44_SIG_BYTES = 2420;
const MLDSA44_PUBKEY_BYTES = 1312;

function keyring(): Keyring {
  return Keyring.import(TEST_MNEMONIC);
}

describe('runPqLab', () => {
  it('🔒 returns a length-2 bundle: [ECDSA 0x00, ML-DSA-44 0x01] — ADR-005 finally exercised', async () => {
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    expect(result.bundle).toHaveLength(2);
    expect(result.bundle.map((e) => e.scheme)).toEqual([SchemeByte.Ecdsa, SchemeByte.MlDsa44]);
  });

  it('both halves are verified IN-WALLET, and the sizes are the FIPS-204 ones', async () => {
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const [ecdsa, mldsa] = result.bundle;

    expect(ecdsa?.verified).toBe(true);
    expect(ecdsa?.signatureBytes).toBe(ECDSA_SIG_BYTES);
    expect(ecdsa?.publicKey).toBeUndefined();

    expect(mldsa?.verified).toBe(true);
    expect(mldsa?.signatureBytes).toBe(MLDSA44_SIG_BYTES);
    expect(mldsa?.publicKeyBytes).toBe(MLDSA44_PUBKEY_BYTES);
  });

  it('KAT: fixed seed + fixed clock + fixed nonce → byte-identical output', async () => {
    const a = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const b = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    expect(b).toEqual(a);
    // Pinned so a change to the message format is a deliberate, visible edit.
    expect(a.message).toBe(
      'QNovaa PQ Lab · BNB Smart Chain Testnet (97) · 2026-07-31T12:00:00Z · 0102030405060708',
    );
    expect(a.digest).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('the digest is the EIP-191 hash of the message carried in the same result', async () => {
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    // Recomputable by anyone holding the result — nothing hidden, and structurally not a tx hash.
    const { hashMessage } = await import('ethers');
    expect(result.digest).toBe(hashMessage(result.message));
  });

  it('runs on testnet 97 and says so in the message', async () => {
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    expect(result.chainId).toBe(PQ_LAB_CHAIN_ID);
    expect(result.chainId).toBe(97);
    expect(result.message).toContain('Testnet (97)');
  });

  it('a fresh nonce makes each run different — the demo is live, not a screenshot', async () => {
    const a = await runPqLab(keyring(), 0, FIXED_MS);
    const b = await runPqLab(keyring(), 0, FIXED_MS);
    expect(b.message).not.toBe(a.message);
    expect(b.digest).not.toBe(a.digest);
  });

  it('🔒 restore-invariant: the same phrase yields the same ML-DSA public key', async () => {
    // This is what makes manifest.json's "your recovery phrase already covers post-quantum
    // accounts" a demonstrable claim rather than a marketing line.
    const a = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const b = await runPqLab(Keyring.import(TEST_MNEMONIC), 0, FIXED_MS, FIXED_NONCE);
    expect(b.bundle[1]?.publicKey).toBe(a.bundle[1]?.publicKey);
  });

  it('🔒 NEGATIVE: the ML-DSA key is DERIVED, not the account secp256k1 key reused', async () => {
    // The fund-loss trap: both are 32 bytes, so @noble throws for neither. Only this comparison
    // proves derivation happened. If it ever fails, MlDsaSigner is being fed a private key.
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const wallet = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(TEST_MNEMONIC), "m/44'/60'/0'/0/0");
    const wrong = ml_dsa44.keygen(getBytes(wallet.privateKey)).publicKey;
    expect(result.bundle[1]?.publicKey).not.toBe(
      `0x${Buffer.from(wrong).toString('hex')}`,
    );
  });

  it('🔒 NEGATIVE: the result carries no address field — a PQ deposit target is unrepresentable', async () => {
    const result = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const keys = [...Object.keys(result), ...result.bundle.flatMap((e) => Object.keys(e))];
    expect(keys).not.toContain('address');
    // And nothing in the payload looks like one.
    expect(JSON.stringify(result)).not.toMatch(/"0x[0-9a-fA-F]{40}"/);
  });

  it('different account indices derive different ML-DSA keys (label separation separates)', async () => {
    const a = await runPqLab(keyring(), 0, FIXED_MS, FIXED_NONCE);
    const b = await runPqLab(keyring(), 1, FIXED_MS, FIXED_NONCE);
    expect(b.bundle[1]?.publicKey).not.toBe(a.bundle[1]?.publicKey);
  });
});
