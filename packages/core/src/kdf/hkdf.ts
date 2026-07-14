/**
 * HKDF-SHA256 via WebCrypto (rules.md allowed source). Domain separation comes
 * from the `info` label (see kdf/labels.ts) — the v2 swap to HKDF-SHAKE256 is a
 * mechanical label-prefix change (architecture.md §4.1).
 */
import { bufferSource, utf8ToBytes } from '../crypto/bytes';

/** Derives `byteLength` bytes from `ikm`, domain-separated by `label`. */
export async function hkdf(ikm: Uint8Array, label: string, byteLength: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey('raw', bufferSource(ikm), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: bufferSource(utf8ToBytes(label)) },
    baseKey,
    byteLength * 8,
  );
  return new Uint8Array(bits);
}
