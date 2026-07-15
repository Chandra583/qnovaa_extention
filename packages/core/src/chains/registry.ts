/**
 * Chain registry + sign-capability allowlist (architecture.md §6).
 * 🔒 rules.md: signing allowed ONLY for BSC 56 / BSC-testnet 97; ETH 1 and
 * Polygon 137 are READ-ONLY. The worker enforces this — UI hiding is convenience.
 * RPC URLs are injected via config (env → shell → here); never hardcoded.
 */

/** Chains known to the MVP. */
export type ChainId = 1 | 56 | 97 | 137;

/** Static + injected configuration for one chain. */
export interface ChainConfig {
  readonly chainId: ChainId;
  readonly name: string;
  readonly nativeSymbol: string;
  readonly explorerUrl: string;
  /** 🔒 true ONLY for BSC 56/97 in MVP — the worker rejects sign requests otherwise. */
  readonly signCapable: boolean;
  /** Ordered failover list, injected from env config — never hardcoded (rules.md §1). */
  readonly rpcUrls: readonly string[];
}

/** RPC URL lists per chain, sourced from env-injected config (VITE_RPC_*). */
export type ChainRpcUrls = Readonly<Record<ChainId, readonly string[]>>;

/**
 * 🔒 THE SIGN ALLOWLIST — a static fact, not config. Only BSC mainnet (56) and testnet (97) are
 * sign-capable in the MVP; ETH (1) and Polygon (137) are READ-ONLY (rules.md §1). This is the
 * check the WORKER runs before signing, so it must NOT depend on RPC URLs (the worker has none).
 * Changing this is a rules.md change, not a code tweak.
 */
const SIGN_CAPABLE: ReadonlySet<number> = new Set([56, 97]);

/** True iff signing is permitted for `chainId`. The worker rejects a SIGN_TX when this is false. */
export function isSignCapable(chainId: number): boolean {
  return SIGN_CAPABLE.has(chainId);
}

/** Builds the chain registry from injected RPC config. Consumed by RpcProvider in task 1.5.1. */
export function createChainRegistry(rpcUrls: ChainRpcUrls): ReadonlyMap<ChainId, ChainConfig> {
  return new Map<ChainId, ChainConfig>([
    [
      56,
      {
        chainId: 56,
        name: 'BNB Smart Chain',
        nativeSymbol: 'BNB',
        explorerUrl: 'https://bscscan.com',
        signCapable: true,
        rpcUrls: rpcUrls[56],
      },
    ],
    [
      97,
      {
        chainId: 97,
        name: 'BNB Smart Chain Testnet',
        nativeSymbol: 'tBNB',
        explorerUrl: 'https://testnet.bscscan.com',
        signCapable: true,
        rpcUrls: rpcUrls[97],
      },
    ],
    [
      1,
      {
        chainId: 1,
        name: 'Ethereum',
        nativeSymbol: 'ETH',
        explorerUrl: 'https://etherscan.io',
        signCapable: false,
        rpcUrls: rpcUrls[1],
      },
    ],
    [
      137,
      {
        chainId: 137,
        name: 'Polygon',
        nativeSymbol: 'POL',
        explorerUrl: 'https://polygonscan.com',
        signCapable: false,
        rpcUrls: rpcUrls[137],
      },
    ],
  ]);
}
