/**
 * Signer registry — dispatch table from descriptor scheme byte to Signer factory
 * (architecture.md §4.3). New scheme = new entry here + new Signer impl, nothing else.
 */
import type { Signer, SchemeId } from './signer';
import { EcdsaSigner } from './ecdsa';
import { SchemeByte } from '../descriptor/descriptor';

/** Constructs a Signer for a scheme from the account's raw private key (worker-only). */
export type SignerFactory = (privateKey: Uint8Array) => Signer;

/** The single scheme→factory dispatch map. ECDSA (0x00) registered in task 1.2. */
export const signerRegistry = new Map<SchemeId, SignerFactory>([
  [SchemeByte.Ecdsa, (privateKey) => new EcdsaSigner(privateKey)],
]);
