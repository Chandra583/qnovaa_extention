/**
 * Active network selection (task 1.8.5.1).
 *
 * 🔒 TESTNET IS THE DEFAULT, AND THAT DEFAULT LIVES HERE — in a fail-closed read, not in a
 * constant someone can edit ([[rules]] §1, ADR-019). An absent key, a corrupt blob, and any value
 * that is not exactly 56 all resolve to 97. The only way to reach mainnet is a deliberate,
 * confirmed write. That matters more than it looks: `SIGN_CAPABLE` already contains 56, so the
 * worker WILL sign a mainnet transaction if asked — this module is what decides whether the UI
 * ever asks.
 *
 * 🔒 READING NEVER WRITES. `e2e/webauthn.spec.ts` asserts the EXACT set of storage keys after
 * onboarding; persisting a default on first read would add one and fail it. It is right to be
 * strict — a wallet that writes keys nobody asked for is one you cannot reason about. So the
 * default is in-memory: no key exists until the user chooses.
 */
import type { StorageAdapter } from '@qnovaa/core';

const NETWORK_KEY = 'qnovaa.network.v1';

/**
 * The chains a user may be ACTIVE on. Deliberately the sign-capable subset ([[rules]] §1: ETH and
 * Polygon are read-only) — the active chain must always be one you can actually send from.
 */
export type ActiveChainId = 56 | 97;

/** 🔒 [[rules]] §1: testnet by default. Mainnet is an explicit user opt-in, never a fallback. */
export const DEFAULT_NETWORK: ActiveChainId = 97;

interface StoredNetwork {
  readonly chainId?: unknown;
}

/**
 * 🔒 Pure read — never writes, not even to persist the default. See the file header.
 * Anything other than a stored `56` reads as testnet.
 */
export async function readNetwork(storage: StorageAdapter): Promise<ActiveChainId> {
  const raw = await storage.get(NETWORK_KEY);
  if (raw === null) {
    return DEFAULT_NETWORK;
  }
  try {
    const value = JSON.parse(raw) as StoredNetwork;
    // 🔒 Explicit === 56, not a cast and not a truthiness check: a corrupt blob, a stringly-typed
    // "56", or a future chain id must all land on testnet. Fail closed toward the safe chain.
    return value.chainId === 56 ? 56 : DEFAULT_NETWORK;
  } catch {
    return DEFAULT_NETWORK;
  }
}

/** Persists the user's choice. Only ever called from an explicit, confirmed UI action. */
export async function writeNetwork(storage: StorageAdapter, chainId: ActiveChainId): Promise<void> {
  await storage.set(NETWORK_KEY, JSON.stringify({ chainId }));
}

/** 🔒 Called on wipe: a wiped device must come back on testnet, like a fresh install. */
export async function clearNetwork(storage: StorageAdapter): Promise<void> {
  await storage.remove(NETWORK_KEY);
}

/** True when the active chain moves real money. Drives the UI's warnings. */
export function isMainnet(chainId: ActiveChainId): boolean {
  return chainId === 56;
}
