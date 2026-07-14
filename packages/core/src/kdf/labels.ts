/**
 * Central HKDF label registry — ALL derivation labels live here, versioned
 * (architecture.md §4.1). 🔒 rules.md: never call HKDF with ad-hoc labels.
 * Pure strings only — NO crypto in this file (crypto arrives in task 1.2).
 */

/** Fixed, versioned derivation labels. Consumed by the KDF helpers in task 1.2.1. */
export const KDF_LABELS = {
  /** Master seed → vault encryption key. */
  VAULT_KEY: 'qnovaa/v1/vault-key',
  /** WebAuthn PRF output → KEK (unlock path, task 1.3). */
  PRF_KEK: 'qnovaa/v1/prf-kek',
} as const;

/** A registered derivation label string. */
export type KdfLabel = (typeof KDF_LABELS)[keyof typeof KDF_LABELS] | AccountLabel;

/** Template type for per-scheme, per-account derivation labels. */
export type AccountLabel = `qnovaa/v1/scheme/0x${string}/account/${number}`;

/**
 * Builds the per-scheme, per-account derivation label (architecture.md §4.1).
 * Pure string helper — the HKDF call itself lands in task 1.2.1.
 */
export function accountLabel(scheme: number, accountIndex: number): AccountLabel {
  const hex = scheme.toString(16).padStart(2, '0');
  return `qnovaa/v1/scheme/0x${hex}/account/${accountIndex}`;
}
