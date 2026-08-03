/**
 * Chain registry + provider factory for the extension shell (task 1.5.1).
 * Wires `createChainRegistry` (core) to the RPC config. 🔒 Providers are built here and injected
 * — components never construct one, and never see a URL.
 *
 * 🔒 Main-thread only (ADR-014). The crypto worker has no network access and must never get any:
 * a vault with nowhere to send data cannot exfiltrate keys.
 */
import {
  FailoverRpcProvider,
  createChainRegistry,
  type ChainConfig,
  type ChainId,
  type RpcProvider,
} from '@qnovaa/core';
import { rpcUrls } from './rpc';

/** The registry, built once from env config. */
export const chains: ReadonlyMap<ChainId, ChainConfig> = createChainRegistry(rpcUrls());

/**
 * Default chain. 🔒 rules.md §1: TESTNET by default — mainnet is an explicit user opt-in. Typed as
 * the sign-capable subset (56 | 97) because the active account must always be one you can send on.
 *
 * ⚠️ knip reports this as an unused export, and literally that is true — the runtime default now
 * lives in `popup/settings/network.ts` (`DEFAULT_NETWORK`). It is KEPT deliberately: it is the
 * named statement of a 🔒 guardrail, and two comments cite it by name
 * (`BalancesPanel.tsx:38`, `core/history/etherscan.ts:40`). Deleting it would leave the rule
 * true but nameless, and silently break those references. If the testnet-default rule is ever
 * re-homed, move this constant — do not just delete it.
 * @public
 */
export const DEFAULT_CHAIN_ID: 56 | 97 = 97;

/**
 * The chains shown across the multi-chain surfaces (Balances 1.6, Activity 1.5.10). Testnet-first.
 * 🔒 Funds you hold — and transfers you received — must never be invisible just because they landed
 * on a chain you are not currently standing on. The active chain governs only what you can SEND.
 */
export const DISPLAY_CHAINS: readonly ChainId[] = [97, 56, 1, 137];

const providers = new Map<ChainId, RpcProvider>();

/** Returns the (memoised) failover provider for a chain. */
export function providerFor(chainId: ChainId): RpcProvider {
  const existing = providers.get(chainId);
  if (existing) {
    return existing;
  }
  const config = chains.get(chainId);
  if (!config) {
    throw new Error(`unknown chain ${String(chainId)}`);
  }
  const provider = new FailoverRpcProvider(chainId, config.rpcUrls);
  providers.set(chainId, provider);
  return provider;
}

/** Chain metadata for the UI (name, symbol, explorer, sign-capability badge). */
export function chainConfig(chainId: ChainId): ChainConfig {
  const config = chains.get(chainId);
  if (!config) {
    throw new Error(`unknown chain ${String(chainId)}`);
  }
  return config;
}
