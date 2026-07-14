/**
 * HKDF-SHA256 via WebCrypto (rules.md allowed source). Domain separation comes
 * from the `info` label (see kdf/labels.ts) — the v2 swap to HKDF-SHAKE256 is a
 * mechanical label-prefix change (architecture.md §4.1).
 *
 * The ikm may be raw bytes OR an already-imported HKDF `CryptoKey` (task 1.3):
 * the WebAuthn PRF output is imported to a CryptoKey in the popup — the only place
 * a DOM API can reach it — and only that unexportable handle crosses into the worker.
 * 🔒 WebCrypto FORBIDS extractable HKDF keys (importKey with extractable=true throws
 * SyntaxError; exportKey throws NotSupportedError), so the raw PRF bytes are
 * unrecoverable from the handle by construction, not by convention.
 */
import { bufferSource, utf8ToBytes } from '../crypto/bytes';

/** Key material accepted by `hkdf`: raw bytes, or an unexportable HKDF key handle. */
export type Ikm = Uint8Array | CryptoKey;

async function asHkdfKey(ikm: Ikm): Promise<CryptoKey> {
  if (ikm instanceof CryptoKey) {
    return ikm;
  }
  // extractable=false is mandatory for HKDF — WebCrypto throws otherwise.
  return crypto.subtle.importKey('raw', bufferSource(ikm), 'HKDF', false, ['deriveBits']);
}

/** Derives `byteLength` bytes from `ikm`, domain-separated by `label`. */
export async function hkdf(ikm: Ikm, label: string, byteLength: number): Promise<Uint8Array> {
  const baseKey = await asHkdfKey(ikm);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: bufferSource(utf8ToBytes(label)) },
    baseKey,
    byteLength * 8,
  );
  return new Uint8Array(bits);
}
