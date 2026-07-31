/**
 * PQ Lab — the shipped, testnet-only post-quantum signing DEMONSTRATION (ADR-022, phases.md 1.9.5).
 *
 * Signs ONE digest with BOTH schemes and verifies both IN-WALLET, returning a genuine length-2
 * `SignatureBundle`. That length is the point: ADR-005 locked `sign()` to an array from day one so
 * hybrid would need no call-site changes, and until now the array has never carried more than one
 * entry. This is the first time the seam is actually exercised — and it is what makes the sanctioned
 * word *hybrid* true rather than decorative.
 *
 * 🔒 WHAT THIS IS NOT, and why each is structural rather than a promise:
 *  - NOT a transaction. The digest is EIP-191 personal-signed (`hashMessage`), and that prefix means
 *    it can never collide with a transaction hash. The output cannot move funds.
 *  - NOT an account. No descriptor is minted, `MlDsaSigner.getAddress()` is never called, and the
 *    result type has no address field. A PQ deposit target is unrepresentable, which matters
 *    because `tx/sign.ts` collapses a bundle through `ethers.Signature.from` (64/65 bytes) — a
 *    2,420-byte ML-DSA signature can never be spent, so a PQ address would be a fund-loss trap.
 *  - NOT an oracle. The caller supplies NO part of the signed message. `nowMs`/`nonce` are injected
 *    only so tests can pin a KAT. A caller-controlled message next to an unlocked vault is a
 *    blind-signing oracle, and this feature is not worth one.
 *  - NOT mainnet. `MlDsaSigner.sign()` refuses any chain but 97 at the core level (1.9.4).
 */
import { getBytes, hashMessage, hexlify, verifyMessage } from 'ethers';
import { randomBytes } from '../crypto/random';
import { bytesToHex } from '../crypto/bytes';
import { SchemeByte } from '../descriptor/descriptor';
import type { Keyring } from '../keyring/keyring';
import { MlDsaSigner, verifyMlDsa } from '../signers/mldsa';

/** 🔒 The ONE chain PQ Lab runs on. A constant, never a parameter. */
export const PQ_LAB_CHAIN_ID = 97 as const;

/** Fixed sizes: ECDSA r‖s‖v, and FIPS-204 ML-DSA-44. Asserted at runtime, not assumed. */
export const ECDSA_SIG_BYTES = 65;
export const MLDSA44_SIG_BYTES = 2420;
export const MLDSA44_PUBKEY_BYTES = 1312;

/**
 * One signature in the demonstration bundle. Public values only — no key material.
 * A discriminated union, so the ECDSA member has no public-key field at all rather than an
 * optional one: the sizes below are part of the type, and `assertSize` earns them.
 */
export type PqLabEntry =
  | {
      readonly scheme: 0x00;
      /** Hex signature. Public by definition: a signature is the thing you broadcast. */
      readonly signature: string;
      readonly signatureBytes: typeof ECDSA_SIG_BYTES;
      /** Whether the wallet verified this signature itself, offline, just now. */
      readonly verified: boolean;
    }
  | {
      readonly scheme: 0x01;
      readonly signature: string;
      readonly signatureBytes: typeof MLDSA44_SIG_BYTES;
      readonly publicKey: string;
      readonly publicKeyBytes: typeof MLDSA44_PUBKEY_BYTES;
      readonly verified: boolean;
    };

/**
 * Asserts a buffer is exactly the size the standard says. This is what makes the literal sizes in
 * `PqLabEntry` honest rather than a cast — if `@noble` or ethers ever changes shape, the demo
 * fails loudly here instead of shipping a frame the response schema would silently reject.
 */
function assertSize<N extends number>(actual: number, expected: N, what: string): N {
  if (actual !== expected) {
    throw new Error(`PQ Lab: ${what} is ${String(actual)} B, expected ${String(expected)} B`);
  }
  return expected;
}

/** The demonstration's public result. 🔒 Deliberately has NO address field. */
export interface PqLabResult {
  readonly chainId: typeof PQ_LAB_CHAIN_ID;
  /** The exact UTF-8 message the worker composed. Carried so the digest below is checkable. */
  readonly message: string;
  /** keccak256 of the EIP-191-prefixed message — a hash of a string in this same object. */
  readonly digest: string;
  /** 🔒 ADR-005's bundle, length 2: [ECDSA 0x00, ML-DSA-44 0x01]. A tuple, so it cannot shrink. */
  readonly bundle: readonly [PqLabEntry, PqLabEntry];
}

/** ISO-8601 to whole seconds — no sub-second noise on screen. */
function isoSeconds(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/**
 * Runs the hybrid PQ demonstration for `accountIndex`.
 *
 * @param nowMs  injected for determinism in tests; the worker passes `Date.now()`
 * @param nonce  injected for determinism in tests; 8 random bytes otherwise, so each run is
 *               visibly live rather than a canned screenshot
 */
export async function runPqLab(
  keyring: Keyring,
  accountIndex: number,
  nowMs: number,
  nonce: Uint8Array = randomBytes(8),
): Promise<PqLabResult> {
  // 🔒 Composed HERE, from nothing the caller chose.
  const message =
    `QNovaa PQ Lab · BNB Smart Chain Testnet (${String(PQ_LAB_CHAIN_ID)}) · ` +
    `${isoSeconds(nowMs)} · ${bytesToHex(nonce)}`;
  const digestHex = hashMessage(message);
  const digest = getBytes(digestHex);
  const req = { accountIndex, chainId: PQ_LAB_CHAIN_ID, digest };

  const ecdsa = keyring.signerFor(accountIndex);
  const mldsa = (await keyring.signerForScheme(SchemeByte.MlDsa44, accountIndex)) as MlDsaSigner;
  try {
    const [ecdsaSig] = await ecdsa.sign(req);
    const [mldsaSig] = await mldsa.sign(req);
    if (!ecdsaSig || !mldsaSig) {
      throw new Error('PQ Lab: a signer returned an empty bundle');
    }

    // Verified IN-WALLET, offline, against this run's own output — not asserted, checked.
    const ecdsaHex = hexlify(ecdsaSig.bytes);
    const ecdsaVerified =
      verifyMessage(message, ecdsaHex).toLowerCase() ===
      (await ecdsa.getAddress({ accountIndex })).toLowerCase();
    const mldsaVerified = verifyMlDsa(mldsa.publicKey, digest, mldsaSig.bytes);

    return {
      chainId: PQ_LAB_CHAIN_ID,
      message,
      digest: digestHex,
      bundle: [
        {
          scheme: SchemeByte.Ecdsa,
          signature: ecdsaHex,
          signatureBytes: assertSize(ecdsaSig.bytes.length, ECDSA_SIG_BYTES, 'ECDSA signature'),
          verified: ecdsaVerified,
        },
        {
          scheme: SchemeByte.MlDsa44,
          signature: hexlify(mldsaSig.bytes),
          signatureBytes: assertSize(mldsaSig.bytes.length, MLDSA44_SIG_BYTES, 'ML-DSA signature'),
          publicKey: hexlify(mldsa.publicKey),
          publicKeyBytes: assertSize(
            mldsa.publicKey.length,
            MLDSA44_PUBKEY_BYTES,
            'ML-DSA public key',
          ),
          verified: mldsaVerified,
        },
      ],
    };
  } finally {
    mldsa.dispose(); // 🔒 wipe the 2,560-byte ML-DSA secret key
  }
}
