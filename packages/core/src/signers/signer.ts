/**
 * The Signer abstraction — THE hybrid seam (architecture.md §4.3, ADR-005).
 * Shape is LOCKED: `sign()` returns a SignatureBundle ARRAY from day one so
 * crypto Phase 1 hybrid (ECDSA + ML-DSA) needs zero call-site changes.
 * 🔒 rules.md Prime Directive 3: no app code calls ethers signing directly.
 */
import type { SignRequest } from '../tx/types';

/**
 * Identifier of a signature scheme; values mirror the descriptor SchemeByte
 * (architecture.md §4.2). Registry dispatch keys off this. Filled by task 1.2.4.
 */
export type SchemeId = number;

/**
 * Reference to a derived account (index within the keyring).
 * Shape finalized alongside the keyring in task 1.2.5.
 */
export interface AccountRef {
  /** Zero-based account index within the derivation tree. */
  readonly accountIndex: number;
}

/**
 * Ordered list of signatures over one request — length 1 in crypto Phase 0 (ECDSA),
 * length ≥2 for hybrid accounts in Phase 1. NEVER collapse to a scalar (ADR-005).
 */
export type SignatureBundle = readonly {
  readonly scheme: SchemeId;
  readonly bytes: Uint8Array;
}[];

/**
 * One signing scheme implementation, dispatched by descriptor scheme byte.
 * Implementations live ONLY in the crypto worker context; first impl in task 1.2.4.2.
 */
export interface Signer {
  /** The scheme this signer produces (mirrors descriptor SchemeByte). */
  readonly scheme: SchemeId;
  /** Derives/returns the checksummed address for an account. Implemented in task 1.2.4.2. */
  getAddress(account: AccountRef): Promise<string>;
  /** Signs a request, returning ALL signatures for the account's scheme set. Task 1.2.4.2. */
  sign(req: SignRequest): Promise<SignatureBundle>;
}
