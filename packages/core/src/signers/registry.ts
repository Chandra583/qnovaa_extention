/**
 * Signer registry — dispatch table from descriptor scheme byte to Signer factory
 * (architecture.md §4.3). New scheme = new entry here + new Signer impl, nothing else.
 * Populated starting with ECDSA in task 1.2.4.
 */
import type { Signer, SchemeId } from './signer';

/**
 * Constructs a Signer for a scheme. Dependency shape (keyring handle etc.)
 * finalized in task 1.2.4.
 */
export type SignerFactory = () => Signer;

/**
 * The single scheme→factory dispatch map. Intentionally EMPTY in the scaffold;
 * task 1.2.4 registers SchemeByte.Ecdsa (0x00).
 */
export const signerRegistry = new Map<SchemeId, SignerFactory>();
