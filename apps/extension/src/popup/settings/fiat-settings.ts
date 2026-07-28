/**
 * Fiat (USD) display settings — phases.md 1.6.3, FR-3.3.
 *
 * 🔒 OFF BY DEFAULT, AND THAT IS THE FEATURE. phases.md 1.6.3 states it, prd.md FR-3.3 states it,
 * and prd.md's privacy-defaults line states it a third time: "a price API call leaks which assets a
 * user holds". Fetching a price from the wallet screen tells a third party that someone is looking
 * at a wallet right now, and which chains they care about. That disclosure must be a thing the user
 * switched on, never a thing they discovered.
 *
 * 🔒 READING NEVER WRITES — same contract as `history-settings.ts`, same reason:
 * `e2e/webauthn.spec.ts` asserts the EXACT storage key set after onboarding, and a lazy
 * "read, then persist the defaults" would add a key and fail it. That test is right to be strict.
 */
import type { StorageAdapter } from '@qnovaa/core';

const SETTINGS_KEY = 'qnovaa.fiat.settings.v1';

export interface FiatSettings {
  readonly enabled: boolean;
}

/**
 * 🔒 OFF. Unlike `history-settings.ts` — where a fresh user gets the convenient on-by-default and
 * only a CORRUPT blob falls back to off — both paths here land in the same place. There is no
 * "convenient" direction for this one: the private answer and the default answer are identical, so
 * a parse failure costs the user nothing they had.
 */
const OFF: FiatSettings = { enabled: false };

function parse(raw: string | null): FiatSettings {
  if (raw === null) {
    return OFF;
  }
  try {
    const value = JSON.parse(raw) as Partial<FiatSettings>;
    // `=== true` and not a truthiness check: anything we do not positively recognise as "on"
    // must read as off, including a blob written by a future version with a different shape.
    return { enabled: value.enabled === true };
  } catch {
    return OFF;
  }
}

/** 🔒 Pure read — never writes, not even to persist the default. See the file header. */
export async function readFiatSettings(storage: StorageAdapter): Promise<FiatSettings> {
  return parse(await storage.get(SETTINGS_KEY));
}

export async function writeFiatSettings(storage: StorageAdapter, settings: FiatSettings): Promise<void> {
  await storage.set(SETTINGS_KEY, JSON.stringify(settings));
}

/**
 * Removes the setting entirely. 🔒 Called on wipe — a wiped device must come back with every
 * phone-home switched off, exactly like a fresh install.
 */
export async function clearFiatSettings(storage: StorageAdapter): Promise<void> {
  await storage.remove(SETTINGS_KEY);
}
