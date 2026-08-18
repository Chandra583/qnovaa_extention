/**
 * ML-DSA-44 signer (scheme 0x01) — the post-quantum half of the hybrid seam
 * (architecture.md §4.3, ADR-007). Wraps `@noble/post-quantum` ml_dsa44 (FIPS-204,
 * final). Its existence PROVES crypto-agility: a scheme radically unlike ECDSA slots
 * in behind the SAME `Signer` interface (ADR-005) via one registry entry, touching no
 * call site. `sign()` returns a length-1 SignatureBundle — the array IS the seam.
 *
 * 🔒 DEMO / TESTNET ONLY (CLAUDE.md §3, phases.md 1.9). This signer is for the investor
 *    hybrid-PQ demo on BSC testnet (97) and must NEVER produce a signature for a mainnet
 *    chain — `sign()` refuses any chainId but 97 at this core level (guardrail 1.9.4).
 * 🔒 The secret key lives ONLY here, inside the crypto worker; never returned or logged.
 * 🔒 ML-DSA is STATELESS — no counter/OTS index (Prime Directive 4; XMSS-class ban).
 */
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js';
import type { AccountRef, SignatureBundle, SchemeId, Signer } from './signer';
import type { SignRequest } from '../tx/types';
import { SchemeByte } from '../descriptor/descriptor';

/** BSC testnet — the ONLY chain this demo signer will sign for. */
const DEMO_CHAIN_ID = 97;

export class MlDsaSigner implements Signer {
  readonly scheme: SchemeId = SchemeByte.MlDsa44;
  readonly #secretKey: Uint8Array;
  /** ML-DSA-44 public key (1,312 B). Public value — safe to read; needed by the 4337 path (1.9.2). */
  readonly publicKey: Uint8Array;

  /**
   * @param seed 32-byte ML-DSA-44 keygen seed. Keygen is deterministic in the seed, so the
   *   same seed always yields the same keypair. (Named `privateKey` at the registry seam to
   *   satisfy `SignerFactory`, but it is a keygen seed, not the raw secret key.)
   */
  constructor(seed: Uint8Array) {
    const { secretKey, publicKey } = ml_dsa44.keygen(seed);
    this.#secretKey = secretKey;
    this.publicKey = publicKey;
  }

  /**
   * 🔒 ALWAYS THROWS. ML-DSA has no EVM-recoverable address, and this method must not invent one.
   *
   * ⚠️ IT USED TO RETURN THE EIP-55 CHECKSUM OF keccak256(publicKey), and that was a fund-loss bug
   * waiting for its first caller. The string it produced was indistinguishable from a real BSC
   * address — `0x`-prefixed, twenty bytes, correctly checksummed — while no key existed that could
   * ever spend from it, because the EVM verifies secp256k1 and nothing else. Anything sent there is
   * unrecoverable, by anyone, permanently. That is the exact trap ADR-024's PQ-account ban exists to
   * prevent, and it sat one call site away the whole time (task 1.10.1b).
   *
   * 🔒 The method cannot simply be deleted: `getAddress` is required by the `Signer` interface, and
   * that interface is deliberately uniform across schemes (ADR-005). Throwing is how a scheme says
   * "I have no address" without breaking the seam.
   *
   * ⚠️ IF YOU ARE HERE FOR 1.9.6.4 — the post-quantum account address does NOT come from this
   * method and never will. It is the **ERC-4337 contract account**, determined by factory ‖ salt ‖
   * EntryPoint (ADR-026), and it must be DEPLOYED before it is ever shown as a receive target. A
   * hash of a public key is not an account. Do not remove this throw to make a call site compile.
   */
  getAddress(_account: AccountRef): Promise<string> {
    return Promise.reject(
      new Error(
        'ML-DSA has no EVM address — a hash of its public key would be unspendable. ' +
          'The post-quantum account is the ERC-4337 contract (ADR-026), not this scheme.',
      ),
    );
  }

  sign(req: SignRequest): Promise<SignatureBundle> {
    // 🔒 Core-level testnet gate (guardrail 1.9.4). Refuse mainnet (56) and read-only (1/137).
    if (req.chainId !== DEMO_CHAIN_ID) {
      throw new Error(
        `ML-DSA demo signer refuses chain ${String(req.chainId)} — testnet (97) only`,
      );
    }
    // Deterministic signing (extraEntropy:false) keeps the demo reproducible; ML-DSA remains
    // secure either way. Argument order is (message, secretKey) in @noble/post-quantum ≥0.6.
    const signature = ml_dsa44.sign(req.digest, this.#secretKey, { extraEntropy: false });
    return Promise.resolve([{ scheme: this.scheme, bytes: signature }]);
  }

  /**
   * 🔒 Best-effort wipe of the 2,560-byte secret key (rules.md §2: zeroize transient secrets).
   * Deliberately NOT on the `Signer` interface — Prime Directive 3 keeps that shape locked, and
   * only code holding the concrete type constructs one, so only it needs to dispose one.
   * Call it in a `finally`. Signing after disposal produces a signature that will not verify.
   */
  dispose(): void {
    this.#secretKey.fill(0);
  }
}

/**
 * Verifies an ML-DSA-44 signature over `digest`. A thin wrapper that keeps the
 * `@noble/post-quantum` import localized to this file (tests and the 1.9.2 verifier use it).
 */
export function verifyMlDsa(publicKey: Uint8Array, digest: Uint8Array, sig: Uint8Array): boolean {
  return ml_dsa44.verify(sig, digest, publicKey);
}
