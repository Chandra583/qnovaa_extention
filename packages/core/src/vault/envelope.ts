/**
 * VaultEnvelope v1 — the encrypted at-rest format and cross-product compatibility
 * contract (architecture.md §3.1). 🔒 Changing this shape requires a version bump +
 * migration (rules.md §2 Workflow). Serializable (base64 fields) so it is JSON-,
 * postMessage-, and chrome.storage-safe.
 *
 * Layout (task 1.2):
 *   passphrase --Argon2id(salt)--> KEK --AES-GCM--> wraps a RANDOM 256-bit vaultSecret
 *   vaultSecret --HKDF("qnovaa/v1/vault-key")--> contentKey --AES-GCM(AAD)--> ct(payload)
 * The vault secret is random (NOT seed-derived) to avoid the bootstrap circularity in
 * §4.1; that label instead domain-separates the content key. Passphrase wrap always
 * present; the PRF wrap (§3.1) is additive in task 1.3.
 */
import { aesGcmDecrypt, aesGcmEncrypt } from '../crypto/aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../crypto/bytes';
import { randomBytes } from '../crypto/random';
import { hkdf } from '../kdf/hkdf';
import { ARGON2_DEFAULT, type Argon2Profile, deriveKek } from '../kdf/argon2';
import { zeroizeAll } from './zeroize';
import { KDF_LABELS } from '../kdf/labels';
import type { VaultEnvelopeV1 } from './protocol';

const SALT_BYTES = 16;
const VAULT_SECRET_BYTES = 32;
const CONTENT_KEY_BYTES = 32;

/** AAD binds envelope version + the account descriptor set (🔒 §3.1 integrity). */
function buildAad(descriptorSetHex: readonly string[]): Uint8Array {
  return utf8ToBytes(JSON.stringify({ v: 1, descriptorSet: descriptorSetHex }));
}

/** Encrypts `payload` into a VaultEnvelope under `passphrase`. */
export async function sealVault(
  payload: Uint8Array,
  passphrase: string,
  descriptorSetHex: readonly string[],
  profile: Argon2Profile = ARGON2_DEFAULT,
): Promise<VaultEnvelopeV1> {
  const salt = randomBytes(SALT_BYTES);
  const kek = await deriveKek(passphrase, salt, profile);
  const vaultSecret = randomBytes(VAULT_SECRET_BYTES);
  const contentKey = await hkdf(vaultSecret, KDF_LABELS.VAULT_KEY, CONTENT_KEY_BYTES);
  try {
    const wrapped = await aesGcmEncrypt(kek, vaultSecret);
    const sealed = await aesGcmEncrypt(contentKey, payload, buildAad(descriptorSetHex));
    return {
      v: 1,
      kdf: {
        alg: 'argon2id',
        memorySize: profile.memorySize,
        iterations: profile.iterations,
        parallelism: profile.parallelism,
        salt: bytesToBase64(salt),
      },
      wraps: [
        { kind: 'pass', iv: bytesToBase64(wrapped.iv), wrappedKey: bytesToBase64(wrapped.ct) },
      ],
      iv: bytesToBase64(sealed.iv),
      aad: { v: 1, descriptorSet: [...descriptorSetHex] },
      ct: bytesToBase64(sealed.ct),
    };
  } finally {
    zeroizeAll(kek, vaultSecret, contentKey); // 🔒 best-effort wipe
  }
}

/** Decrypts a VaultEnvelope; throws if `passphrase` is wrong or the data is tampered. */
export async function openVault(envelope: VaultEnvelopeV1, passphrase: string): Promise<Uint8Array> {
  if (envelope.v !== 1 || envelope.kdf.alg !== 'argon2id') {
    throw new Error('unsupported vault envelope');
  }
  const passWrap = envelope.wraps.find((w) => w.kind === 'pass');
  if (!passWrap) {
    throw new Error('vault envelope missing passphrase wrap');
  }
  const kek = await deriveKek(passphrase, base64ToBytes(envelope.kdf.salt), {
    memorySize: envelope.kdf.memorySize,
    iterations: envelope.kdf.iterations,
    parallelism: envelope.kdf.parallelism,
  });
  let vaultSecret: Uint8Array | undefined;
  let contentKey: Uint8Array | undefined;
  try {
    // wrong passphrase → GCM auth failure here
    vaultSecret = await aesGcmDecrypt(
      kek,
      base64ToBytes(passWrap.iv),
      base64ToBytes(passWrap.wrappedKey),
    );
    contentKey = await hkdf(vaultSecret, KDF_LABELS.VAULT_KEY, CONTENT_KEY_BYTES);
    return await aesGcmDecrypt(
      contentKey,
      base64ToBytes(envelope.iv),
      base64ToBytes(envelope.ct),
      buildAad(envelope.aad.descriptorSet),
    );
  } finally {
    zeroizeAll(kek, vaultSecret, contentKey);
  }
}
