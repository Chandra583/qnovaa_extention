/**
 * Active network selection (task 1.8.5.1; default reversed by ADR-027, task 1.10.1).
 *
 * 🔒 THE DEFAULT DEPENDS ON WHETHER A WALLET ALREADY EXISTS, and that is the whole design.
 * ADR-027 moved NEW installs to mainnet (56) — v0.1.2 shipped to real users who funded what they
 * thought was their wallet, saw `0.0`, and had no way to know they were on a network whose coins
 * are worthless by construction. But it also promises that existing users are never silently moved
 * onto a chain that spends real money.
 *
 * Both promises are only keepable if a fresh install can be told apart from an existing user whose
 * preference is missing — and to storage those look identical, because both are an absent key. The
 * vault envelope is what distinguishes them:
 *
 *   key = 56 or 97               → honoured exactly
 *   no vault                     → fresh profile       → 56 (ADR-027)
 *   vault stamped `netEra: v2`   → set up under v0.2+  → 56 (ADR-027)
 *   vault with no era stamp      → pre-v0.2 user       → 97 (the default they installed under)
 *
 * ⚠️ FIXED 2026-08-18. This used to ask `hasExistingVault()`, and that shipped ADR-027 with NO
 * observable effect: onboarding writes the envelope before the wallet screen ever reads the
 * network, so EVERY user — including one who installed seconds ago — looked "existing" and got the
 * testnet fallback. The era is now stamped at `commit()`, the one moment a new wallet and an
 * upgrade genuinely differ. The unit test that "proved" the old behaviour passed only because it
 * called `readNetwork` against empty storage, a state the wallet screen never renders in.
 *
 * ⚠️ A NAIVE FLIP OF THE CONSTANT WOULD HAVE BEEN A FUND-LOSS BUG. The old module failed CLOSED:
 * every unreadable state resolved to testnet. Changing only the constant inverts that into failing
 * OPEN — a user practising on testnet whose blob is corrupted lands on mainnet, and their next
 * "practice" send spends real BNB. The corrupt branch below therefore still resolves to 97 whenever
 * a vault exists; only genuinely-fresh profiles get mainnet.
 *
 * 🔒 READING NEVER WRITES. `e2e/webauthn.spec.ts` asserts the EXACT set of storage keys after
 * onboarding; persisting a default on first read would add one and fail it. It is right to be
 * strict — a wallet that writes keys nobody asked for is one you cannot reason about. So the
 * default stays in-memory: no key exists until the user chooses.
 */
import type { StorageAdapter } from '@qnovaa/core';
import { readInstallEra } from '../vault/client';

const NETWORK_KEY = 'qnovaa.network.v1';

/**
 * The chains a user may be ACTIVE on. Deliberately the sign-capable subset ([[rules]] §1: ETH and
 * Polygon are read-only) — the active chain must always be one you can actually send from.
 */
export type ActiveChainId = 56 | 97;

/** 🔒 ADR-027: a FRESH INSTALL lands on mainnet. Not a fallback — see `FALLBACK_NETWORK`. */
export const DEFAULT_NETWORK: ActiveChainId = 56;

/**
 * 🔒 Where an EXISTING wallet lands when its preference is unreadable. Deliberately NOT
 * `DEFAULT_NETWORK`: an unreadable preference must never be resolved toward spending real money.
 */
export const FALLBACK_NETWORK: ActiveChainId = 97;

interface StoredNetwork {
  readonly chainId?: unknown;
}

/**
 * 🔒 Pure read — never writes, not even to persist the default. See the file header.
 */
export async function readNetwork(storage: StorageAdapter): Promise<ActiveChainId> {
  const raw = await storage.get(NETWORK_KEY);

  // 🔒 An unreadable preference resolves by INSTALL AGE, not by a constant. A fresh profile has no
  // funds to lose and gets ADR-027's mainnet default; only a wallet with NO era stamp predates
  // that decision and keeps the network it was installed under until the user changes it.
  if (raw === null) {
    return (await readInstallEra(storage)) === 'legacy' ? FALLBACK_NETWORK : DEFAULT_NETWORK;
  }

  try {
    const value = JSON.parse(raw) as StoredNetwork;
    // 🔒 Explicit === comparisons, never a cast or a truthiness check: a stringly-typed "56" or a
    // chain id we do not support must not be trusted into the active slot.
    if (value.chainId === 56) {
      return 56;
    }
    if (value.chainId === 97) {
      return 97;
    }
    return (await readInstallEra(storage)) === 'legacy' ? FALLBACK_NETWORK : DEFAULT_NETWORK;
  } catch {
    return (await readInstallEra(storage)) === 'legacy' ? FALLBACK_NETWORK : DEFAULT_NETWORK;
  }
}

/** Persists the user's choice. Only ever called from an explicit, confirmed UI action. */
export async function writeNetwork(storage: StorageAdapter, chainId: ActiveChainId): Promise<void> {
  await storage.set(NETWORK_KEY, JSON.stringify({ chainId }));
}

/**
 * 🔒 Called on wipe. A wiped device has no vault, so it comes back on the FRESH-INSTALL default —
 * which is now mainnet. That is intended: after a wipe there is nothing to lose and nothing to
 * silently move, so the "never move an existing user" guarantee does not apply.
 */
export async function clearNetwork(storage: StorageAdapter): Promise<void> {
  await storage.remove(NETWORK_KEY);
}

/** True when the active chain moves real money. Drives the UI's warnings. */
export function isMainnet(chainId: ActiveChainId): boolean {
  return chainId === 56;
}
