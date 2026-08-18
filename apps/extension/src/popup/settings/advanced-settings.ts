/**
 * Advanced settings (task 1.10.1) — the switches most people should never need to find.
 *
 * 🔒 "Show test networks" is OFF by default (ADR-027). Testnet stops being a thing you stumble onto
 * and becomes a thing you go looking for. The code is NOT deleted: e2e drives it, QA needs it, and
 * a user who wants to practise a send before risking real money deserves somewhere free to do it.
 *
 * 🔒 READING NEVER WRITES — same contract as `network.ts`, `fiat-settings.ts` and
 * `history-settings.ts`, and for the same reason: `e2e/webauthn.spec.ts` asserts the EXACT storage
 * key set after onboarding, and a lazy "read, then persist the default" would add a key and fail it.
 */
import type { StorageAdapter } from '@qnovaa/core';

const ADVANCED_KEY = 'qnovaa.advanced.v1';

export interface AdvancedSettings {
  /** Whether test networks appear in the UI at all. */
  readonly showTestNetworks: boolean;
}

/** 🔒 Hidden. Anything not positively recognised as "on" reads as off. */
const HIDDEN: AdvancedSettings = { showTestNetworks: false };

export async function readAdvancedSettings(storage: StorageAdapter): Promise<AdvancedSettings> {
  const raw = await storage.get(ADVANCED_KEY);
  if (raw === null) {
    return HIDDEN;
  }
  try {
    const value = JSON.parse(raw) as Partial<AdvancedSettings>;
    // `=== true`, not a truthiness check: a blob written by a future version with a different
    // shape must read as off rather than accidentally revealing the switch.
    return { showTestNetworks: value.showTestNetworks === true };
  } catch {
    return HIDDEN;
  }
}

export async function writeAdvancedSettings(
  storage: StorageAdapter,
  settings: AdvancedSettings,
): Promise<void> {
  await storage.set(ADVANCED_KEY, JSON.stringify(settings));
}

/**
 * Whether the network selector should be rendered.
 *
 * 🔒 THE `activeChainId === 97` CLAUSE IS A TRAPDOOR GUARD, NOT A CONVENIENCE. Every existing
 * v0.1.2 user is on testnet and none of them has this flag set, so gating purely on the flag would
 * hide the only control that gets them back to mainnet — they would be stranded on a network whose
 * coins are worthless, with no visible way off. Anyone already standing on testnet can always see
 * the selector, regardless of the flag.
 */
export function shouldShowNetworkSelector(
  settings: AdvancedSettings,
  activeChainId: 56 | 97,
): boolean {
  return settings.showTestNetworks || activeChainId === 97;
}
