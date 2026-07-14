/**
 * ECDSA-secp256k1 signer (scheme 0x00) — crypto Phase 0 workhorse.
 * STUB: bodies implemented in task 1.2.4.2 (ethers v6 inside the crypto worker ONLY).
 */
import type { AccountRef, SignatureBundle, SchemeId, Signer } from './signer';
import type { SignRequest } from '../tx/types';
import { SchemeByte } from '../descriptor/descriptor';

/** ECDSA signer stub — every method throws until task 1.2.4.2 fills it. */
export class EcdsaSigner implements Signer {
  readonly scheme: SchemeId = SchemeByte.Ecdsa;

  getAddress(_account: AccountRef): Promise<string> {
    throw new Error('TODO task 1.2.4.2');
  }

  sign(_req: SignRequest): Promise<SignatureBundle> {
    throw new Error('TODO task 1.2.4.2');
  }
}
