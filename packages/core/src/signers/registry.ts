/**
 * Signer registry — dispatch table from descriptor scheme byte to Signer factory
 * (architecture.md §4.3). New scheme = new entry here + new Signer impl, nothing else.
 */
import type { Signer, SchemeId } from './signer';
import { EcdsaSigner } from './ecdsa';
import { MlDsaSigner } from './mldsa';
import { SchemeByte } from '../descriptor/descriptor';

/** Constructs a Signer for a scheme from the account's raw private key (worker-only). */
export type SignerFactory = (privateKey: Uint8Array) => Signer;

/** The single scheme→factory dispatch map. ECDSA (0x00) registered in task 1.2. */
export const signerRegistry = new Map<SchemeId, SignerFactory>([
  [SchemeByte.Ecdsa, (privateKey) => new EcdsaSigner(privateKey)],
  // ML-DSA-44 (0x01) — testnet-only PQ demo (1.9.1). The seed arrives via the same
  // Uint8Array seam; the signer is otherwise indistinguishable to callers (ADR-005/007).
  [SchemeByte.MlDsa44, (privateKey) => new MlDsaSigner(privateKey)],
]);
