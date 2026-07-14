/**
 * Passkey enrolment, shared by the popup and the full-tab onboarding page (task 1.3).
 *
 * 🔒 THE ORPHAN GUARD. A passkey cannot be deleted programmatically. If we register one and then
 * lose track of it — say the user cancels the second (PRF) tap — every retry would strand another
 * orphan credential on their authenticator, forever. So the metadata is persisted the INSTANT
 * `create()` resolves, and an existing credential is REUSED rather than re-created.
 *
 * 🔒 The returned PRF key is an unexportable CryptoKey handle (ADR-009). It is handed straight to
 * the worker and dropped — it never enters React state or the zustand store.
 */
import type { PrfEnrollment } from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import { enrollment, evaluatePrf, newPrfSalt, registerPasskey, type PasskeyMeta } from './webauthn';

export interface EnrolContext {
  readonly client: VaultClient;
  /** Whether this device can host a platform passkey at all. */
  readonly available: boolean;
  /** An already-registered credential, if any — reused, never duplicated. */
  readonly existing: PasskeyMeta | null;
  /** Called the moment a NEW credential exists, before anything else can fail. */
  readonly onRegistered: (meta: PasskeyMeta) => void;
}

/**
 * Enrols (or reuses) a passkey and evaluates its PRF.
 * Returns `undefined` when there is no passkey or it cannot do PRF — that is the 1.3.3 fallback,
 * and it is a perfectly valid wallet: the passphrase wrap is ALWAYS written.
 */
export async function enrolPasskey({
  client,
  available,
  existing,
  onRegistered,
}: EnrolContext): Promise<PrfEnrollment | undefined> {
  if (!available) {
    return undefined;
  }
  const salt = newPrfSalt();
  let meta = existing;
  let key: CryptoKey | null = null;

  if (!meta) {
    const registration = await registerPasskey(salt);
    meta = registration.meta;
    key = registration.key; // non-null iff create() already returned PRF results
    await client.savePasskey(meta); // 🔒 orphan guard — before anything else can fail
    onRegistered(meta);
  }
  if (!meta.prfSupported) {
    return undefined; // passkey works, no PRF → passphrase fallback (1.3.3)
  }
  key ??= await evaluatePrf(meta.credentialId, salt); // the second tap
  return enrollment(meta, salt, key);
}
