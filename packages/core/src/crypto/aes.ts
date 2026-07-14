/**
 * AES-256-GCM via WebCrypto (rules.md allowed source). 🔒 Every encryption
 * generates a FRESH 96-bit random IV; IVs are never reused. Authentication tag
 * is appended by WebCrypto — a flipped bit fails `decrypt` (tamper detection).
 */
import { bufferSource } from './bytes';
import { randomBytes } from './random';

const IV_BYTES = 12; // 96-bit GCM IV

/** IV + ciphertext (tag appended) from one encryption. */
export interface AesGcmCiphertext {
  readonly iv: Uint8Array;
  readonly ct: Uint8Array;
}

async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bufferSource(rawKey), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Encrypts with a fresh IV; optional AAD is authenticated but not encrypted. */
export async function aesGcmEncrypt(
  rawKey: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): Promise<AesGcmCiphertext> {
  const iv = randomBytes(IV_BYTES);
  const key = await importAesKey(rawKey);
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv: bufferSource(iv), additionalData: bufferSource(aad) }
    : { name: 'AES-GCM', iv: bufferSource(iv) };
  const ct = await crypto.subtle.encrypt(params, key, bufferSource(plaintext));
  return { iv, ct: new Uint8Array(ct) };
}

/** Decrypts; throws (WebCrypto OperationError) if the tag or AAD fails to verify. */
export async function aesGcmDecrypt(
  rawKey: Uint8Array,
  iv: Uint8Array,
  ct: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const key = await importAesKey(rawKey);
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv: bufferSource(iv), additionalData: bufferSource(aad) }
    : { name: 'AES-GCM', iv: bufferSource(iv) };
  const pt = await crypto.subtle.decrypt(params, key, bufferSource(ct));
  return new Uint8Array(pt);
}
