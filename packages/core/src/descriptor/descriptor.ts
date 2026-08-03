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

/**
 * Flag bit 0 — entitlement / premium tier (architecture.md §4.2).
 *
 * ⚠️ Nothing reads this yet, and it was listed for deletion in the 2026-08 dead-code sweep. KEPT
 * deliberately: it is the name of bit 0 in a **published, versioned wire format** (ADR-006), and
 * `AccountDescriptor.flags` above documents that bit as entitlement. Deleting the constant would
 * leave the bit specified-but-nameless, and the next person to need it would re-derive the
 * literal by hand — exactly the inline bit-twiddling rules.md §2 forbids. The cost of keeping it
 * is one unused constant; the cost of removing it is a format detail with no symbol.
 * @public
 */
export const FLAG_ENTITLEMENT = 0b0000_0001;

/** Current descriptor format version. */
export const DESCRIPTOR_VERSION = 0x01;

function assertByte(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`descriptor.${name} must be a byte (0–255), got ${value}`);
  }
}

/**
 * Reads one byte, narrowing away the `undefined` that `noUncheckedIndexedAccess` adds to every
 * indexed read.
 *
 * 🔒 This exists so `decodeDescriptor` needs no cast. It previously used
 * `bytes as unknown as [number, number, number, number]`, which asserted a shape the compiler
 * could not check — on the ONE function that parses a public, versioned wire format. The throw is
 * unreachable after the length check above it; that is the point. Never replace this with
 * destructuring defaults (`const [v = 0] = bytes`) — that would turn a malformed descriptor into a
 * plausible-looking valid one, which is strictly worse than the cast it replaced.
 */
function byteAt(bytes: Uint8Array, index: number): number {
  const value = bytes[index];
  if (value === undefined) {
    throw new RangeError(`descriptor byte ${String(index)} is missing`);
  }
  return value;
}

/** Encodes a descriptor to its 4-byte wire form. */
export function encodeDescriptor(descriptor: AccountDescriptor): Uint8Array {
  assertByte('version', descriptor.version);
  assertByte('scheme', descriptor.scheme);
  assertByte('params', descriptor.params);
  assertByte('flags', descriptor.flags);
  return new Uint8Array([descriptor.version, descriptor.scheme, descriptor.params, descriptor.flags]);
}

/** Decodes and validates a 4-byte descriptor. */
export function decodeDescriptor(bytes: Uint8Array): AccountDescriptor {
  if (bytes.length !== DESCRIPTOR_LENGTH) {
    throw new RangeError(`descriptor must be ${DESCRIPTOR_LENGTH} bytes, got ${bytes.length}`);
  }
  return {
    version: byteAt(bytes, 0),
    scheme: byteAt(bytes, 1),
    params: byteAt(bytes, 2),
    flags: byteAt(bytes, 3),
  };
}
