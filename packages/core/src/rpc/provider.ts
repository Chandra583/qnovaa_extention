/**
 * RpcProvider — per-chain RPC access with ordered failover (architecture.md §6).
 * 🔒 rules.md: ALL RPC access goes through this abstraction; no URLs in components.
 * Implemented in task 1.5.1.
 */
import type { ChainId } from '../chains/registry';

/** RPC configuration for one chain, derived from the chain registry. */
export interface ChainRpcConfig {
  readonly chainId: ChainId;
  /** Ordered failover list (official → publicnode → …). */
  readonly urls: readonly string[];
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- stub; surface defined in task 1.5.1
export interface RpcProvider {} // task 1.5.1
