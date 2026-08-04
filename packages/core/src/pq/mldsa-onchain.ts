/**
 * ML-DSA-44 public-key expansion for on-chain verification (phases.md 1.9.6.1, ADR-026).
 *
 * An on-chain ML-DSA verifier cannot afford to expand the public key itself — deriving the matrix
 * Â from ρ costs far more gas than the verification. So the expanded form is precomputed off-chain
 * and stored once per account. This module produces exactly the `PubKey { aHat, tr, t1 }` struct
 * that ZKNOX's `ZKNOX_dilithium.sol` reads (see `zknox-eval.md`).
 *
 * 🔒 PUBLIC DATA ONLY. Every input and output here is derived from the PUBLIC key. No secret, no
 * seed, no signing. That is why this lives in core rather than behind the crypto-worker boundary,
 * and why it may be called from the main thread.
 *
 * 🔒 NOT A CRYPTOGRAPHIC PRIMITIVE. SHAKE comes from `@noble/hashes` (rules.md §1 allowed source).
 * What is implemented here is the FIPS-204 *encoding and transform* layer — rejection sampling,
 * NTT, bit unpacking — which is deterministic public-key arithmetic, not a primitive. It is
 * KAT-tested against ZKNOX's Python reference, which is what their Solidity verifier was built
 * from, so "our expansion matches theirs" is verified rather than assumed.
 *
 * 🔒 NIST PATH ONLY — SHAKE128/SHAKE256. ZKNOX ships a second verifier, `ZKNOX_ethdilithium`,
 * whose key expansion uses a Keccak PRNG instead. A key expanded that way fails verification
 * against the standard contract with NO diagnostic — it simply returns false. Never substitute
 * keccak here to "match the EVM"; that is the poqeth failure mode (see `kat-result.md`).
 */
import { shake128, shake256 } from '@noble/hashes/sha3.js';

/** FIPS-204 ML-DSA-44 parameters (§4, Table 1). */
const Q = 8380417;
const N = 256;
/** Rows of Â / entries of t1. */
const K = 4;
/** Columns of Â. */
const L = 4;
/** Dropped low-order bits of t (t1 is t >> d). */
const D = 13;
/** Root of unity used by the NTT (FIPS-204 §7.5). */
const ZETA = 1753;

/** Coefficients packed per 256-bit word: 8 × 32 bits, most significant first. */
const COEFFS_PER_WORD = 8;
const WORDS_PER_POLY = N / COEFFS_PER_WORD;

/**
 * The on-chain form of an ML-DSA-44 public key — the `PubKey` struct in `ZKNOX_dilithium.sol`.
 * `aHat` and `t1` are coefficient arrays already packed into 256-bit words, ready for ABI encoding.
 */
export interface OnChainPublicKey {
  /** Â in the NTT domain, `[K][L][32]` packed words. */
  readonly aHat: readonly (readonly bigint[])[][];
  /** `tr = SHAKE256(pk, 64)` — precomputed on-chain to save a hash. */
  readonly tr: Uint8Array;
  /** t1 scaled by 2^d and NTT-transformed, `[K][32]` packed words. */
  readonly t1: readonly (readonly bigint[])[];
}

/** Bit-reversal of an 8-bit value — the NTT's zeta ordering (FIPS-204 §7.5). */
function bitrev8(x: number): number {
  let r = 0;
  for (let i = 0; i < 8; i++) r |= ((x >> i) & 1) << (7 - i);
  return r;
}

/** zetas[i] = ZETA^bitrev8(i) mod Q. Computed rather than table-pasted, so it cannot be mistyped. */
const ZETAS: readonly number[] = (() => {
  const out = new Array<number>(N);
  for (let i = 0; i < N; i++) {
    let acc = 1n;
    const e = BigInt(bitrev8(i));
    const base = BigInt(ZETA);
    const q = BigInt(Q);
    // square-and-multiply in bigint — this runs once at module load, speed is irrelevant
    for (let bit = 7n; bit >= 0n; bit--) {
      acc = (acc * acc) % q;
      if ((e >> bit) & 1n) acc = (acc * base) % q;
    }
    out[i] = Number(acc);
  }
  return out;
})();

/**
 * In-place forward NTT over Z_q (FIPS-204 Algorithm 41). Operates on 256 coefficients.
 * Plain number arithmetic is safe here: products stay under Q² ≈ 7.0e13 < 2^53.
 */
function ntt(w: Int32Array): void {
  let m = 0;
  for (let len = 128; len >= 1; len >>= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      m += 1;
      const zeta = ZETAS[m];
      /* c8 ignore next */
      if (zeta === undefined) throw new Error('NTT zeta index out of range');
      for (let j = start; j < start + len; j++) {
        const a = w[j] ?? 0;
        const b = w[j + len] ?? 0;
        const t = (zeta * b) % Q;
        w[j + len] = (a - t + Q) % Q;
        w[j] = (a + t) % Q;
      }
    }
  }
}

/**
 * RejNTTPoly (FIPS-204 Algorithm 30): sample a polynomial already in the NTT domain, by rejection
 * sampling a SHAKE128 stream three bytes at a time.
 *
 * ⚠️ The output is NOT run through `ntt()` — matrix entries are *defined* to be in the NTT domain.
 * Transforming again would be silently wrong.
 */
function rejNttPoly(seed: Uint8Array): Int32Array {
  const out = new Int32Array(N);
  let filled = 0;
  // Generous stream: rejection wastes ~19% of draws, so 3·N·2 bytes is far beyond what is needed.
  let stream = shake128(seed, { dkLen: 3 * N * 2 });
  let i = 0;
  while (filled < N) {
    if (i + 3 > stream.length) {
      // Astronomically unlikely; extend rather than fail.
      stream = shake128(seed, { dkLen: stream.length * 2 });
      i = 0;
      filled = 0;
      out.fill(0);
      continue;
    }
    const b0 = stream[i] ?? 0;
    const b1 = stream[i + 1] ?? 0;
    const b2 = stream[i + 2] ?? 0;
    i += 3;
    const z = b0 + (b1 << 8) + ((b2 & 0x7f) << 16);
    if (z < Q) out[filled++] = z;
  }
  return out;
}

/**
 * ExpandA (FIPS-204 Algorithm 32).
 * 🔒 Seed order is `ρ ‖ byte(s) ‖ byte(r)` — COLUMN byte first, then row. Swapping them produces a
 * well-formed matrix that verifies nothing.
 */
function expandA(rho: Uint8Array): Int32Array[][] {
  const a: Int32Array[][] = [];
  for (let r = 0; r < K; r++) {
    const row: Int32Array[] = [];
    for (let s = 0; s < L; s++) {
      const seed = new Uint8Array(rho.length + 2);
      seed.set(rho, 0);
      seed[rho.length] = s;
      seed[rho.length + 1] = r;
      row.push(rejNttPoly(seed));
    }
    a.push(row);
  }
  return a;
}

/**
 * SimpleBitUnpack for t1 (FIPS-204 Algorithm 18, b = 10). Each polynomial occupies 320 bytes:
 * 256 coefficients × 10 bits, little-endian bit order within the stream.
 */
function unpackT1(packed: Uint8Array): Int32Array {
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const bit = i * 10;
    const byte = bit >> 3;
    const shift = bit & 7;
    const lo = packed[byte] ?? 0;
    const mid = packed[byte + 1] ?? 0;
    const hi = packed[byte + 2] ?? 0;
    out[i] = ((lo >> shift) | (mid << (8 - shift)) | (hi << (16 - shift))) & 0x3ff;
  }
  return out;
}

/**
 * Packs 256 coefficients into 32 words of 8 × 32-bit lanes.
 *
 * 🔒 LSB-FIRST: coefficient `i` occupies bits `[(i % 8) * 32, +32)`, so the FIRST coefficient sits
 * in the LOW lane. This mirrors ZKNOX's `compact_256`:
 *     b[(i * m) // 256] |= a[i] << ((i % (256 // m)) * m)
 * Packing most-significant-lane-first instead produces a perfectly well-formed key that the
 * verifier rejects with no diagnostic — which is exactly what happened on the first attempt here.
 */
function compact256(poly: Int32Array): bigint[] {
  const words: bigint[] = [];
  for (let w = 0; w < WORDS_PER_POLY; w++) {
    let acc = 0n;
    for (let c = 0; c < COEFFS_PER_WORD; c++) {
      acc |= BigInt(poly[w * COEFFS_PER_WORD + c] ?? 0) << BigInt(c * 32);
    }
    words.push(acc);
  }
  return words;
}

/**
 * Expands a raw 1,312-byte ML-DSA-44 public key into the form an on-chain verifier consumes.
 *
 * The result is ~22.4 KB once ABI-encoded — a ~17× blowup, written once per account via SSTORE2.
 * 🔒 That is close to the EVM's 24,576-byte contract size limit; re-measure before reusing this for
 * any other parameter set.
 *
 * @param publicKey the 1,312-byte key exactly as `@noble/post-quantum` `ml_dsa44` emits it.
 */
export function expandPublicKeyForChain(publicKey: Uint8Array): OnChainPublicKey {
  const expected = 32 + (K * N * 10) / 8;
  if (publicKey.length !== expected) {
    throw new RangeError(
      `ML-DSA-44 public key must be ${String(expected)} bytes, got ${String(publicKey.length)}`,
    );
  }

  const rho = publicKey.subarray(0, 32);
  const tr = shake256(publicKey, { dkLen: 64 });

  const aHat = expandA(rho).map((row) => row.map(compact256));

  // t1 is stored shifted right by d; the verifier needs it scaled back and NTT-transformed.
  const t1: bigint[][] = [];
  const polyBytes = (N * 10) / 8;
  for (let i = 0; i < K; i++) {
    const start = 32 + i * polyBytes;
    const coeffs = unpackT1(publicKey.subarray(start, start + polyBytes));
    for (let j = 0; j < N; j++) {
      coeffs[j] = Number((BigInt(coeffs[j] ?? 0) * (1n << BigInt(D))) % BigInt(Q));
    }
    ntt(coeffs);
    t1.push(compact256(coeffs));
  }

  return { aHat, tr, t1 };
}
