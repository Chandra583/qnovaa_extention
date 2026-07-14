/**
 * ECDSA-secp256k1 signer (scheme 0x00) — crypto Phase 0 workhorse (architecture.md §4.3).
 * Wraps ethers v6 `SigningKey` (ADR-004). 🔒 The private key lives ONLY here, inside the
 * crypto worker; it is never returned or logged. `sign()` returns a length-1
 * SignatureBundle — the array is the hybrid seam (ADR-005).
 */
import { SigningKey, computeAddress, getBytes } from 'ethers';
import type { AccountRef, SignatureBundle, SchemeId, Signer } from './signer';
import type { SignRequest } from '../tx/types';
import { SchemeByte } from '../descriptor/descriptor';

export class EcdsaSigner implements Signer {
  readonly scheme: SchemeId = SchemeByte.Ecdsa;
  readonly #signingKey: SigningKey;
  readonly #address: string;

  constructor(privateKey: Uint8Array) {
    this.#signingKey = new SigningKey(privateKey);
    this.#address = computeAddress(this.#signingKey.publicKey);
  }

  getAddress(_account: AccountRef): Promise<string> {
    return Promise.resolve(this.#address);
  }

  sign(req: SignRequest): Promise<SignatureBundle> {
    const signature = this.#signingKey.sign(req.digest);
    return Promise.resolve([{ scheme: this.scheme, bytes: getBytes(signature.serialized) }]);
  }
}
