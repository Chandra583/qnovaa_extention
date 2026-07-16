/**
 * History provider factory for the extension shell (task 1.5.7).
 *
 * 🔒 NOTHING IS READ FROM THE ENVIRONMENT HERE, AND THAT IS THE POINT. There is no
 * `VITE_ETHERSCAN_KEY`, no default key, and no new line in `.env.example` — the absence is a
 * decision, not an oversight. Decision D bans API keys in client code, and a `VITE_` var is
 * client code the moment it is baked into a shipped bundle: a key you ship is a key you have
 * published, and it turns every user's traffic into one identifiable stream.
 *
 * The key therefore arrives at runtime, from the user, out of settings (ADR-018).
 *
 * 🔒 Main-thread only (ADR-014) — same rule as `config/chains.ts`, same reason.
 */
import { EtherscanHistoryProvider, type ChainId, type HistoryProvider } from '@qnovaa/core';

/**
 * Builds a history provider for `chainId` using the USER'S key.
 * Throws `HistoryError('unsupported-chain')` for a chain we have no index for — deliberately at
 * construction, so an unsupported chain has no object that could send a request.
 *
 * Not memoised (unlike `providerFor`): the key can change in settings at any time, and a cached
 * provider would keep using a key the user just removed.
 */
export function historyProviderFor(chainId: ChainId, apiKey: string): HistoryProvider {
  return new EtherscanHistoryProvider(chainId, { apiKey });
}
