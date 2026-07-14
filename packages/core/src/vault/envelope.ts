/**
 * VaultEnvelope v1 — the encrypted at-rest format and cross-product compatibility
 * contract (architecture.md §3.1). 🔒 Changing this shape requires a version bump +
 * migration (rules.md §2 Workflow). Serializable (base64 fields) so it is JSON-,
 * postMessage-, and chrome.storage-safe.
 *
 * Layout (task 1.2 + the additive PRF wrap of task 1.3):
 *   ONE random 256-bit vaultSecret, wrapped once per credential:
 *     passphrase --Argon2id(salt)--> KEK --AES-GCM--> wraps vaultSecret   ["pass", ALWAYS]
 *     WebAuthn PRF --HKDF("qnovaa/v1/prf-kek")--> KEK --AES-GCM--> wraps  ["prf", additive]
 *   vaultSecret --HKDF("qnovaa/v1/vault-key")--> contentKey --AES-GCM(AAD)--> ct(payload)
 *
 * The vault secret is random (NOT seed-derived) to avoid the bootstrap circularity in
 * §4.1; that label instead domain-separates the content key. Because both wraps cover the
 * SAME secret, adding or losing a passkey never re-encrypts the payload.
 *
 * 🔒 The passphrase wrap is ALWAYS present — enforced by `assertPassphrase` below, not by
 * review. PRF is additive, never a replacement (rules.md §3 Auth; decision A).
 */
import { aesGcmDecrypt, aesGcmEncrypt } from '../crypto/aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../crypto/bytes';
import { randomBytes } from '../crypto/random';
import { hkdf } from '../kdf/hkdf';
import { ARGON2_DEFAULT, type Argon2Profile, deriveKek } from '../kdf/argon2';
import { zeroizeAll } from './zeroize';
import { KDF_LABELS } from '../kdf/labels';
import type { PrfEnrollment, VaultCredential, VaultEnvelopeV1, VaultWrap } from './protocol';

const SALT_BYTES = 16;
const VAULT_SECRET_BYTES = 32;
const CONTENT_KEY_BYTES = 32;
const KEK_BYTES = 32;

/** Thrown when a credential cannot unwrap the vault secret (wrong pass / wrong key / no wrap). */
export class VaultAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultAuthError';
  }
}

/**
 * AAD binds envelope version + the account descriptor set + THE WRAP SET (🔒 §3.1 integrity).
 *
 * Binding the wrap set defeats a real downgrade attack: an attacker with write access to
 * storage could otherwise DELETE the prf wrap, leaving a perfectly valid passphrase-only
 * envelope. The popup would quietly fall back to asking for the passphrase — which a
 * keylogger can capture, while a passkey cannot. That silently converts "attacker needs
 * your physical authenticator" into "attacker needs a keylogger". With the wraps bound,
 * stripping or swapping one changes the AAD and the outer GCM tag fails: a hard, loud error.
 *
 * This costs nothing legitimate. LOSING an authenticator leaves the wraps array intact —
 * the prf wrap is merely unusable — so the passphrase still opens the vault, exactly as
 * rules.md §3 requires. Only MUTATION of the wrap set fails, which is the attack.
 *
 * Only public metadata is bound (kind + credentialId + prfSalt). `wrappedKey`/`iv` are
 * already authenticated by their own GCM tag under their own KEK.
 */
function buildAad(
  descriptorSetHex: readonly string[],
  wraps: readonly VaultWrap[],
): Uint8Array {
  const boundWraps = wraps.map((w) =>
    w.kind === 'prf'
      ? { kind: w.kind, credentialId: w.credentialId, prfSalt: w.prfSalt }
      : { kind: w.kind },
  );
  return utf8ToBytes(JSON.stringify({ v: 1, descriptorSet: descriptorSetHex, wraps: boundWraps }));
}

/**
 * 🔒 The passphrase-wrap-always invariant, in code. A PRF-only vault would be
 * unrecoverable if the authenticator were lost, and is forbidden outright by
 * rules.md §3 ("invent password-only or PRF-only modes" → do NOT).
 */
function assertPassphrase(passphrase: string): void {
  if (passphrase.length === 0) {
    throw new VaultAuthError('🔒 a passphrase wrap is mandatory — PRF is additive, never sole');
  }
}

/** Derives the 256-bit KEK for the PRF path (WebAuthn PRF output → HKDF). */
function derivePrfKek(key: CryptoKey): Promise<Uint8Array> {
  return hkdf(key, KDF_LABELS.PRF_KEK, KEK_BYTES);
}

/**
 * Seals `payload` into a VaultEnvelope. The passphrase wrap is always written; when `prf`
 * is supplied, a second wrap of the SAME vault secret is added for passwordless unlock.
 */
export async function sealVault(
  payload: Uint8Array,
  passphrase: string,
  descriptorSetHex: readonly string[],
  profile: Argon2Profile = ARGON2_DEFAULT,
  prf?: PrfEnrollment,
): Promise<VaultEnvelopeV1> {
  assertPassphrase(passphrase);

  const salt = randomBytes(SALT_BYTES);
  const passKek = await deriveKek(passphrase, salt, profile);
  const vaultSecret = randomBytes(VAULT_SECRET_BYTES);
  const contentKey = await hkdf(vaultSecret, KDF_LABELS.VAULT_KEY, CONTENT_KEY_BYTES);
  let prfKek: Uint8Array | undefined;
  try {
    // Every wrap gets its own fresh IV (aesGcmEncrypt generates one per call).
    const passWrapped = await aesGcmEncrypt(passKek, vaultSecret);
    const wraps: VaultEnvelopeV1['wraps'] = [
      { kind: 'pass', iv: bytesToBase64(passWrapped.iv), wrappedKey: bytesToBase64(passWrapped.ct) },
    ];

    if (prf) {
      prfKek = await derivePrfKek(prf.key);
      const prfWrapped = await aesGcmEncrypt(prfKek, vaultSecret);
      wraps.push({
        kind: 'prf',
        credentialId: prf.credentialId,
        prfSalt: prf.prfSalt,
        iv: bytesToBase64(prfWrapped.iv),
        wrappedKey: bytesToBase64(prfWrapped.ct),
      });
    }

    // AAD is computed from the FINAL wrap set, so the wraps are cryptographically pinned.
    const sealed = await aesGcmEncrypt(contentKey, payload, buildAad(descriptorSetHex, wraps));
    return {
      v: 1,
      kdf: {
        alg: 'argon2id',
        memorySize: profile.memorySize,
        iterations: profile.iterations,
        parallelism: profile.parallelism,
        salt: bytesToBase64(salt),
      },
      wraps,
      iv: bytesToBase64(sealed.iv),
      aad: { v: 1, descriptorSet: [...descriptorSetHex] },
      ct: bytesToBase64(sealed.ct),
    };
  } finally {
    zeroizeAll(passKek, prfKek, vaultSecret, contentKey); // 🔒 best-effort wipe
  }
}

/**
 * Unwraps the vault secret with `credential`, returning the KEK and the wrap it matched.
 * 🔒 Never reveals WHICH check failed — a wrong passphrase and a wrong PRF key are
 * indistinguishable to the caller (both surface as AUTH_FAILED).
 */
async function selectWrap(
  envelope: VaultEnvelopeV1,
  credential: VaultCredential,
): Promise<{ kek: Uint8Array; iv: string; wrappedKey: string }> {
  if (credential.kind === 'pass') {
    const wrap = envelope.wraps.find((w) => w.kind === 'pass');
    if (!wrap) {
      throw new VaultAuthError('vault envelope missing passphrase wrap');
    }
    const kek = await deriveKek(credential.passphrase, base64ToBytes(envelope.kdf.salt), {
      memorySize: envelope.kdf.memorySize,
      iterations: envelope.kdf.iterations,
      parallelism: envelope.kdf.parallelism,
    });
    return { kek, iv: wrap.iv, wrappedKey: wrap.wrappedKey };
  }

  // PRF path: match the wrap enrolled for THIS credential.
  const wrap = envelope.wraps.find(
    (w) => w.kind === 'prf' && w.credentialId === credential.credentialId,
  );
  if (!wrap || wrap.kind !== 'prf') {
    throw new VaultAuthError('no PRF wrap for this credential');
  }
  return { kek: await derivePrfKek(credential.key), iv: wrap.iv, wrappedKey: wrap.wrappedKey };
}

/**
 * Decrypts a VaultEnvelope with either credential kind. Throws if the credential is wrong
 * or the data was tampered with (AES-GCM authentication failure — not a string compare).
 */
export async function openVault(
  envelope: VaultEnvelopeV1,
  credential: VaultCredential,
): Promise<Uint8Array> {
  if (envelope.v !== 1 || envelope.kdf.alg !== 'argon2id') {
    throw new VaultAuthError('unsupported vault envelope');
  }
  const { kek, iv, wrappedKey } = await selectWrap(envelope, credential);
  let vaultSecret: Uint8Array | undefined;
  let contentKey: Uint8Array | undefined;
  try {
    // wrong passphrase / wrong PRF key → GCM auth failure here
    vaultSecret = await aesGcmDecrypt(kek, base64ToBytes(iv), base64ToBytes(wrappedKey));
    contentKey = await hkdf(vaultSecret, KDF_LABELS.VAULT_KEY, CONTENT_KEY_BYTES);
    // 🔒 AAD is recomputed from the STORED wrap set — a stripped or swapped wrap changes it
    // and this decrypt fails authentication.
    return await aesGcmDecrypt(
      contentKey,
      base64ToBytes(envelope.iv),
      base64ToBytes(envelope.ct),
      buildAad(envelope.aad.descriptorSet, envelope.wraps),
    );
  } finally {
    zeroizeAll(kek, vaultSecret, contentKey);
  }
}
