/**
 * 4-byte crypto-agile account descriptor `[version|scheme|params|flags]`
 * (architecture.md §4.2, ADR-006). Codec SHAPES are locked here; bodies in task 1.2.3.
 */

/** Signature/KEM scheme byte — the unit of crypto-agility (architecture.md §4.2). */
export enum SchemeByte {
  /** ECDSA-secp256k1 — crypto Phase 0 (active). */
  Ecdsa = 0x00,
  /** ML-DSA-44 — testnet demo / crypto Phase 1 (ADR-007). */
  MlDsa44 = 0x01,
  /** SLH-DSA-128s — backup-auth seam, crypto Phase 1 🔮. */
  SlhDsa128s = 0x02,
  /** ML-KEM-768 — messaging keypair (not a signer) 🔮. */
  MlKem768 = 0x03,
}

/** Byte length of every encoded descriptor — a public, versioned format (ADR-006). */
export const DESCRIPTOR_LENGTH = 4;

/**
 * Decoded account descriptor. `flags` bit0 = entitlement/premium tier; bits 1–7 reserved.
 * Codec implemented in task 1.2.3.
 */
export interface AccountDescriptor {
  /** Descriptor format version (0x01 for v1). */
  readonly version: number;
  /** Signature/KEM scheme (SchemeByte). */
  readonly scheme: SchemeByte;
  /** Scheme-specific parameter byte. */
  readonly params: number;
  /** Flag bits — bit0: entitlement; bits 1–7 reserved. */
  readonly flags: number;
}

/** Encodes a descriptor to its 4-byte wire form. Implemented in task 1.2.3. */
export function encodeDescriptor(_descriptor: AccountDescriptor): Uint8Array {
  throw new Error('TODO task 1.2.3');
}

/** Decodes and validates a 4-byte descriptor. Implemented in task 1.2.3. */
export function decodeDescriptor(_bytes: Uint8Array): AccountDescriptor {
  throw new Error('TODO task 1.2.3');
}
