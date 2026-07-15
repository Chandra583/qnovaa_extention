/**
 * Multi-chain native balance service (task 1.6.2).
 *
 * Reads the native balance for one address across several chains and CACHES the last-known values
 * in storage — so the dashboard shows something instantly on open, then refreshes. 🔒 Public data
 * only (addresses, balances). No fiat conversion: a price API call leaks which assets a user holds
 * (product.md privacy stance), so fiat is off and not built.
 *
 * No multicall3 in the MVP: one account across a handful of chains is a few `eth_getBalance` reads —
 * cheaper to keep simple than to add a contract dependency. Multicall is the documented next step
 * if token-balance fan-out grows.
 */
import type { ChainId, RpcProvider, StorageAdapter } from '@qnovaa/core';

const BALANCE_KEY = 'qnovaa.balances.v1';

/** One chain's native balance for the active address. */
export interface ChainBalance {
  readonly chainId: ChainId;
  /** Native balance in wei, as a decimal string (JSON can't hold bigint). */
  readonly wei: string;
  /** ms epoch of the read; null when this is a never-fetched placeholder. */
  readonly fetchedAt: number | null;
}

type Cache = Record<string, Record<string, ChainBalance>>; // address → chainId → balance

async function readCache(storage: StorageAdapter): Promise<Cache> {
  const raw = await storage.get(BALANCE_KEY);
  return raw === null ? {} : (JSON.parse(raw) as Cache);
}

/** Last-known balances for `address` on `chains` — instant, may be stale (fetchedAt shows age). */
export async function cachedBalances(
  storage: StorageAdapter,
  address: string,
  chains: readonly ChainId[],
): Promise<ChainBalance[]> {
  const cache = await readCache(storage);
  const forAddr = cache[address.toLowerCase()] ?? {};
  return chains.map(
    (chainId) => forAddr[String(chainId)] ?? { chainId, wei: '0', fetchedAt: null },
  );
}

/**
 * Fetches fresh native balances across `chains`, writes them to the cache, and returns them.
 * A chain whose RPC fails keeps its last-known cached value (a transient outage shouldn't blank the
 * dashboard). `nowMs` is injected so the read is deterministic under test.
 */
export async function refreshBalances(
  storage: StorageAdapter,
  providerFor: (chainId: ChainId) => RpcProvider,
  address: string,
  chains: readonly ChainId[],
  nowMs: number,
): Promise<ChainBalance[]> {
  const cache = await readCache(storage);
  const key = address.toLowerCase();
  const forAddr = { ...(cache[key] ?? {}) };

  const results = await Promise.all(
    chains.map(async (chainId): Promise<ChainBalance> => {
      try {
        const wei = await providerFor(chainId).getBalance(address);
        return { chainId, wei: wei.toString(), fetchedAt: nowMs };
      } catch {
        // keep the last-known value on a transient RPC failure
        return forAddr[String(chainId)] ?? { chainId, wei: '0', fetchedAt: null };
      }
    }),
  );

  for (const b of results) {
    forAddr[String(b.chainId)] = b;
  }
  cache[key] = forAddr;
  await storage.set(BALANCE_KEY, JSON.stringify(cache));
  return results;
}
