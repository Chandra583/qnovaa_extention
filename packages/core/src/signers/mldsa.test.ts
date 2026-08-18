/**
 * ML-DSA-44 signer tests (phases.md 1.9.1 DONE = "proves the seam"). Covers the crypto DoD
 * (CLAUDE.md §2): a fixed-seed KAT, a sign→verify property round-trip, a bit-flip
 * authentication-failure test, and a negative test for the 🔒 rule this code touches — the
 * demo signer must refuse any chainId but BSC testnet (97). Fixed test seeds only; no secrets.
 */
import { describe, expect, it } from 'vitest';
import { hexlify } from 'ethers';
import { MlDsaSigner, verifyMlDsa } from './mldsa';
import { signerRegistry } from './registry';
import { SchemeByte } from '../descriptor/descriptor';

/** Fixed 32-byte keygen seed → deterministic keypair. Not a real secret (all 0x07). */
const TEST_SEED = new Uint8Array(32).fill(7);
/** Deterministic ML-DSA-44 public-key prefix for TEST_SEED (locks keygen behavior). */
const PUBKEY_PREFIX = '0x224c619220720e1a';
/** A fixed 32-byte "digest" to sign. */
const DIGEST = new Uint8Array(32).fill(9);

/** ML-DSA-44 fixed byte sizes (FIPS-204). */
const MLDSA44_PUBKEY_BYTES = 1312;
const MLDSA44_SIG_BYTES = 2420;

const TESTNET = 97;

describe('MlDsaSigner (scheme 0x01)', () => {
  it('KAT: fixed seed derives a deterministic 1,312-byte public key', () => {
    const a = new MlDsaSigner(TEST_SEED);
    const b = new MlDsaSigner(TEST_SEED);
    expect(a.publicKey).toHaveLength(MLDSA44_PUBKEY_BYTES);
    expect(hexlify(a.publicKey.slice(0, 8))).toBe(PUBKEY_PREFIX);
    // Same seed → same public key (keygen is deterministic in the seed).
    expect(hexlify(b.publicKey)).toBe(hexlify(a.publicKey));
  });

  it('reports scheme 0x01 (mirrors the descriptor SchemeByte)', () => {
    expect(new MlDsaSigner(TEST_SEED).scheme).toBe(0x01);
    expect(SchemeByte.MlDsa44).toBe(0x01);
  });

  it('proves the seam: the registry dispatches 0x01 → an ML-DSA signer', () => {
    const factory = signerRegistry.get(SchemeByte.MlDsa44);
    expect(factory).toBeDefined();
    const signer = factory?.(TEST_SEED);
    expect(signer?.scheme).toBe(0x01);
  });

  it('signs a testnet request into a length-1 bundle of 2,420-byte ML-DSA signature', async () => {
    const signer = new MlDsaSigner(TEST_SEED);
    const bundle = await signer.sign({ accountIndex: 0, chainId: TESTNET, digest: DIGEST });
    expect(bundle).toHaveLength(1);
    const [first] = bundle;
    if (!first) {
      throw new Error('empty signature bundle');
    }
    expect(first.scheme).toBe(0x01);
    expect(first.bytes).toHaveLength(MLDSA44_SIG_BYTES);
  });

  it('property: a produced signature verifies against the public key', async () => {
    const signer = new MlDsaSigner(TEST_SEED);
    const [sig] = await signer.sign({ accountIndex: 0, chainId: TESTNET, digest: DIGEST });
    if (!sig) {
      throw new Error('empty signature bundle');
    }
    expect(verifyMlDsa(signer.publicKey, DIGEST, sig.bytes)).toBe(true);
  });

  it('rejects a flipped signature bit (authentication failure)', async () => {
    const signer = new MlDsaSigner(TEST_SEED);
    const [sig] = await signer.sign({ accountIndex: 0, chainId: TESTNET, digest: DIGEST });
    if (!sig) {
      throw new Error('empty signature bundle');
    }
    const tampered = Uint8Array.from(sig.bytes);
    tampered[0] ^= 0x01;
    expect(verifyMlDsa(signer.publicKey, DIGEST, tampered)).toBe(false);
  });

  it('rejects a signature over a different digest', async () => {
    const signer = new MlDsaSigner(TEST_SEED);
    const [sig] = await signer.sign({ accountIndex: 0, chainId: TESTNET, digest: DIGEST });
    if (!sig) {
      throw new Error('empty signature bundle');
    }
    const otherDigest = new Uint8Array(32).fill(11);
    expect(verifyMlDsa(signer.publicKey, otherDigest, sig.bytes)).toBe(false);
  });

  /**
   * ⚠️ REPLACES a test that pinned the OLD behaviour — `getAddress` returning a deterministic EIP-55
   * fingerprint. That assertion was rewritten rather than extended because the behaviour it guarded
   * is the hazard being removed, and this rewrite moves toward the guard rather than around it
   * (task 1.10.1b). Keeping it would have meant asserting that a fund-loss shape still exists.
   */
  it('🔒 getAddress REFUSES — an ML-DSA "address" would be unspendable by anyone, forever', async () => {
    // It used to return keccak256(publicKey)'s last 20 bytes, checksummed: a string
    // indistinguishable from a fundable BSC address, for which no spending key can exist because
    // the EVM verifies secp256k1 and nothing else. One call site away from losing someone's money.
    const signer = new MlDsaSigner(TEST_SEED);
    await expect(signer.getAddress({ accountIndex: 0 })).rejects.toThrow(/no EVM address/i);
  });

  it('🔒 the refusal names where a PQ account address really comes from', async () => {
    // The message has to do real work: a future 1.9.6.4 implementer who hits this must learn that
    // the answer is the ERC-4337 contract account, not that they should delete the throw.
    const signer = new MlDsaSigner(TEST_SEED);
    await expect(signer.getAddress({ accountIndex: 0 })).rejects.toThrow(/ERC-4337/);
  });

  it('🔒 refusing an address does not break the Signer seam — signing still works', () => {
    // ADR-005's interface is uniform across schemes on purpose. A scheme that has no address must
    // still be a valid Signer, or the seam that makes crypto-agility real is the thing that broke.
    const signer = new MlDsaSigner(TEST_SEED);
    expect(signer.scheme).toBe(SchemeByte.MlDsa44);
    expect(typeof signer.sign).toBe('function');
  });

  // 🔒 Guardrail 1.9.4 (enforced here at the core level): testnet (97) ONLY.
  it('🔒 refuses to sign for mainnet (56) and read-only chains (1, 137)', () => {
    const signer = new MlDsaSigner(TEST_SEED);
    for (const chainId of [56, 1, 137] as const) {
      expect(() => signer.sign({ accountIndex: 0, chainId, digest: DIGEST })).toThrow(
        /testnet \(97\) only/,
      );
    }
  });

  it('🔒 signs for BSC testnet (97)', async () => {
    const signer = new MlDsaSigner(TEST_SEED);
    await expect(
      signer.sign({ accountIndex: 0, chainId: TESTNET, digest: DIGEST }),
    ).resolves.toHaveLength(1);
  });
});
