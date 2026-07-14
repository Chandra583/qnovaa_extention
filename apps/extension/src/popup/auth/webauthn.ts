/**
 * WebAuthn passkey auth (phases.md 1.3, decision A: hybrid PRF).
 * THE ONLY FILE that touches `navigator.credentials`. It lives in the popup because
 * WebAuthn is a DOM API — there is no worker equivalent, so the PRF output *must*
 * materialize on the main thread. That is unavoidable, not a shortcut.
 *
 * WHAT THE CryptoKey HANDOFF BUYS — and what it does NOT. 🔒 Read before "improving" this.
 * The PRF output is imported into an HKDF `CryptoKey` and the raw buffer is wiped at once.
 * WebCrypto FORBIDS extractable HKDF keys (importKey with extractable=true throws
 * SyntaxError; exportKey throws NotSupportedError), so the handle crossing postMessage
 * cannot surrender its BYTES to anyone — no raw secret ever enters a serializable frame,
 * a log, React state, or storage.
 *
 * It does NOT restore the worker boundary against a COMPROMISED POPUP. Code running in the
 * popup holds the handle and can derive the KEK with it, and the envelope is public — so a
 * popup-level attacker can open the vault without the worker's help. The same is true of the
 * passphrase path. PRF's real protection is against an AT-REST / offline attacker (stolen
 * disk, exfiltrated chrome.storage): the ciphertext is worthless without the authenticator
 * and a user-verification gesture. Saying more than that would be dishonest.
 *
 * RELYING PARTY: `rp.id` is deliberately OMITTED. Chrome then defaults the RP to the
 * extension's own origin (`chrome-extension://<id>`). Naming a domain instead would require
 * host permissions, which the MVP manifest forbids (permissions: ["storage"] only).
 */
import {
  base64ToBytes,
  bufferSource,
  bytesToBase64,
  type PrfEnrollment,
  type VaultCredential,
} from '@qnovaa/core';

/** Public passkey metadata (phases.md 1.3.1.2). 🔒 Contains no secrets. */
export interface PasskeyMeta {
  readonly credentialId: string; // base64
  readonly prfSupported: boolean;
}

/** A fresh registration: the credential, plus the PRF key if the authenticator gave it up early. */
export interface Registration {
  readonly meta: PasskeyMeta;
  /** Non-null when `create()` already returned PRF results — saves the user a second tap. */
  readonly key: CryptoKey | null;
}

/** Typed failure states for the unlock UX (phases.md 1.3.4.2). */
export type PasskeyErrorCode =
  | 'UNSUPPORTED' // no platform authenticator on this device
  | 'CANCELLED' // user dismissed the prompt / authenticator removed
  | 'NO_PRF' // passkey works, but has no PRF → passphrase fallback
  | 'FAILED'; // anything else — deliberately undifferentiated

export class PasskeyError extends Error {
  constructor(
    readonly code: PasskeyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PasskeyError';
  }
}

const PRF_SALT_BYTES = 32;
const USER_HANDLE_BYTES = 16;
const CHALLENGE_BYTES = 32;

/** 🔒 CSPRNG only — never Math.random (rules.md §1 Crypto). */
function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** PRF results are typed `BufferSource` (ArrayBuffer | ArrayBufferView) — narrow, never cast. */
function toBytes(source: BufferSource): Uint8Array {
  return source instanceof ArrayBuffer
    ? new Uint8Array(source)
    : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
}

/** A dismissed prompt (or a yanked authenticator) surfaces as NotAllowedError/AbortError. */
function classify(err: unknown): PasskeyError {
  if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
    return new PasskeyError('CANCELLED', 'passkey prompt dismissed');
  }
  // 🔒 never echo the raw error — it can carry request details (rules.md §2).
  return new PasskeyError('FAILED', 'passkey operation failed');
}

/**
 * 🔒 Imports raw PRF bytes as an unexportable HKDF key and wipes the source.
 * This is the ONLY place raw PRF bytes exist on the main thread, and they exist for
 * exactly the duration of this function.
 */
async function importPrf(source: BufferSource): Promise<CryptoKey> {
  const raw = toBytes(source);
  try {
    // extractable=false is MANDATORY for HKDF — WebCrypto rejects `true` outright.
    return await crypto.subtle.importKey('raw', bufferSource(raw), 'HKDF', false, ['deriveBits']);
  } finally {
    raw.fill(0);
  }
}

/** True when this device can host a platform passkey (Touch ID / Windows Hello). */
export async function isPasskeyAvailable(): Promise<boolean> {
  if (!globalThis.PublicKeyCredential) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Fresh public PRF salt — a domain separator for the PRF evaluation, NOT a secret.
 *  🔒 It must stay STABLE for the life of the wrap: regenerating it derives a different
 *  KEK and would brick the prf wrap. It is generated once, at registration, and then read
 *  back from the envelope forever after. */
export function newPrfSalt(): string {
  return bytesToBase64(randomBytes(PRF_SALT_BYTES));
}

/**
 * Registers the passkey. Requests PRF *with* an eval input: WebAuthn L3 permits an
 * authenticator to return PRF results at creation, and when it does we skip the second tap
 * entirely. When it doesn't, `key` is null and the caller must call `evaluatePrf`.
 *
 * 🔒 The caller MUST persist the returned `meta` immediately. A created passkey cannot be
 * deleted programmatically — if we forget it, a retry strands another orphan credential on
 * the authenticator, forever.
 */
export async function registerPasskey(prfSalt: string, existing?: PasskeyMeta): Promise<Registration> {
  if (!(await isPasskeyAvailable())) {
    throw new PasskeyError('UNSUPPORTED', 'no platform authenticator available');
  }
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        // rp.id omitted on purpose — Chrome defaults it to the extension origin (see header).
        rp: { name: 'QNovaa' },
        user: {
          id: bufferSource(randomBytes(USER_HANDLE_BYTES)),
          name: 'QNovaa Wallet',
          displayName: 'QNovaa Wallet',
        },
        challenge: bufferSource(randomBytes(CHALLENGE_BYTES)),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          userVerification: 'required',
        },
        attestation: 'none', // 🔒 no server to verify it; attestation would only leak device info
        // Don't strand a second credential on an authenticator that already has ours.
        excludeCredentials: existing
          ? [{ type: 'public-key', id: bufferSource(base64ToBytes(existing.credentialId)) }]
          : [],
        extensions: { prf: { eval: { first: bufferSource(base64ToBytes(prfSalt)) } } },
      },
    });
  } catch (err) {
    throw classify(err);
  }
  if (!(credential instanceof PublicKeyCredential)) {
    throw new PasskeyError('FAILED', 'unexpected credential type');
  }
  const prf = credential.getClientExtensionResults().prf;
  const meta: PasskeyMeta = {
    credentialId: bytesToBase64(new Uint8Array(credential.rawId)),
    prfSupported: prf?.enabled === true,
  };
  // Most authenticators report `enabled` here but withhold the results until an assertion.
  const key = prf?.results?.first ? await importPrf(prf.results.first) : null;
  return { meta, key };
}

/**
 * Evaluates the PRF for an existing credential (the second registration tap, and every
 * unlock thereafter). 🔒 Returns only the unexportable handle — never the bytes.
 */
export async function evaluatePrf(credentialId: string, prfSalt: string): Promise<CryptoKey> {
  let assertion: Credential | null;
  try {
    assertion = await navigator.credentials.get({
      publicKey: {
        // rpId omitted — see header.
        challenge: bufferSource(randomBytes(CHALLENGE_BYTES)),
        allowCredentials: [
          { type: 'public-key', id: bufferSource(base64ToBytes(credentialId)), transports: ['internal'] },
        ],
        userVerification: 'required',
        extensions: { prf: { eval: { first: bufferSource(base64ToBytes(prfSalt)) } } },
      },
    });
  } catch (err) {
    throw classify(err);
  }
  if (!(assertion instanceof PublicKeyCredential)) {
    throw new PasskeyError('FAILED', 'unexpected assertion type');
  }
  const first = assertion.getClientExtensionResults().prf?.results?.first;
  if (!first) {
    // The authenticator asserted but has no PRF → the 1.3.3 fallback path.
    throw new PasskeyError('NO_PRF', 'authenticator does not support PRF');
  }
  return importPrf(first);
}

/**
 * The no-PRF fallback gate (phases.md 1.3.3.1): a bare assertion before the passphrase screen.
 *
 * 🔒 BE HONEST ABOUT THIS. The worker never sees or verifies this assertion, so it provides
 * ZERO cryptographic protection — the actual protection on this path is Argon2id(passphrase).
 * It is a UX / shoulder-surf gate, nothing more. Do not describe it as "auth" anywhere.
 * Making it meaningful would require storing the credential public key and verifying the
 * assertion signature inside the worker — deferred, not silently omitted.
 */
export async function assertPasskeyGate(credentialId: string): Promise<void> {
  try {
    await navigator.credentials.get({
      publicKey: {
        challenge: bufferSource(randomBytes(CHALLENGE_BYTES)),
        allowCredentials: [
          { type: 'public-key', id: bufferSource(base64ToBytes(credentialId)), transports: ['internal'] },
        ],
        userVerification: 'required',
      },
    });
  } catch (err) {
    throw classify(err);
  }
}

/** Builds the enrollment material for the additive PRF wrap (the worker seals it). */
export function enrollment(meta: PasskeyMeta, prfSalt: string, key: CryptoKey): PrfEnrollment {
  return { credentialId: meta.credentialId, prfSalt, key };
}

/** Builds the unlock credential from an existing passkey. */
export async function prfCredential(
  credentialId: string,
  prfSalt: string,
): Promise<VaultCredential> {
  return { kind: 'prf', credentialId, key: await evaluatePrf(credentialId, prfSalt) };
}
