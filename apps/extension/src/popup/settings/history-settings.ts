/**
 * Incoming-history settings (task 1.5.7).
 *
 * 🔒 READING NEVER WRITES. `e2e/webauthn.spec.ts` asserts the EXACT set of storage keys after
 * onboarding; a lazy "read, then persist the defaults" would add a key and fail it. That test is
 * right to be strict — a wallet that writes keys nobody asked for is a wallet whose storage you
 * cannot reason about. So `readHistorySettings` is pure: no key exists until the user saves one.
 *
 * 🔒 The API key is stored in PLAINTEXT, deliberately (SECURITY.md A8). It is not key material —
 * PD1 enumerates that set (seed, mnemonic, entropy, private key, KEK, PRF output) and a
 * rate-limit token is not in it, so PD2 ("everything persisted is ciphertext") does not reach it.
 * Sealing it into the VaultEnvelope would force an ask-before format change + migration for no
 * real gain: anyone holding a storage dump already holds the envelope.
 */
import type { StorageAdapter } from '@qnovaa/core';

const SETTINGS_KEY = 'qnovaa.history.settings.v1';

/** User's choices for incoming-transfer history. */
export interface HistorySettings {
  readonly enabled: boolean;
  /** The USER'S Etherscan key. QNovaa ships none (ADR-018). Empty = not configured. */
  readonly apiKey: string;
}

/**
 * ON by default, with no user key — incoming transfers "just work" via the QNovaa proxy (1.5.10).
 * The PRIVATE paths remain available and explicit: DISABLE the feature (no phone-home at all), or
 * supply your OWN Etherscan key (routes direct to Etherscan, bypassing our proxy). See the 1.5.10
 * ADR — this default reverses ADR-018's off-by-default for the shipping-to-normal-users goal.
 */
const DEFAULTS: HistorySettings = { enabled: true, apiKey: '' };

/**
 * 🔒 The FAIL-CLOSED fallback for a CORRUPT blob — distinct from DEFAULTS. A fresh user (no blob)
 * gets the convenient on-by-default; but a blob we cannot parse means "something is wrong", and the
 * safe read of "wrong" is the private one (off, no phone-home), never on. So corruption costs a
 * feature, never privacy — the invariant survives the on-by-default flip (1.5.10).
 */
const CORRUPT_FALLBACK: HistorySettings = { enabled: false, apiKey: '' };

function parse(raw: string | null): HistorySettings {
  if (raw === null) {
    return DEFAULTS;
  }
  try {
    const value = JSON.parse(raw) as Partial<HistorySettings>;
    return {
      enabled: value.enabled === true,
      apiKey: typeof value.apiKey === 'string' ? value.apiKey : '',
    };
  } catch {
    return CORRUPT_FALLBACK;
  }
}

/** 🔒 Pure read — never writes, not even to persist defaults. See the file header. */
export async function readHistorySettings(storage: StorageAdapter): Promise<HistorySettings> {
  return parse(await storage.get(SETTINGS_KEY));
}

export async function writeHistorySettings(
  storage: StorageAdapter,
  settings: HistorySettings,
): Promise<void> {
  await storage.set(SETTINGS_KEY, JSON.stringify(settings));
}

/**
 * Removes the settings entirely. 🔒 Called on wipe: a "wiped" device still carrying a token that
 * links to the user's named Etherscan account is exactly the residue wipe exists to remove.
 */
export async function clearHistorySettings(storage: StorageAdapter): Promise<void> {
  await storage.remove(SETTINGS_KEY);
}

/**
 * The gate: is the feature usable? Since 1.5.10 a key is NO LONGER required — enabled is enough,
 * because the proxy covers the keyless path. A user key, when present, is an optional override
 * (direct-to-Etherscan) rather than a precondition.
 */
export function isHistoryConfigured(settings: HistorySettings): boolean {
  return settings.enabled;
}
