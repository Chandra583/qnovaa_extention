/**
 * History provider factory for the extension shell (task 1.5.7; proxy in 1.5.10).
 *
 * 🔒 STILL NO API KEY IN CLIENT CODE (Decision D / ADR-018). What changed in 1.5.10 is that
 * incoming history is now ON by default via a QNovaa PROXY: the wallet calls the proxy, and the
 * proxy injects the shared Etherscan key SERVER-SIDE. The client ships a proxy URL, never a key —
 * a URL is not a secret. Privacy-conscious users can still supply their OWN key in settings, which
 * routes their requests straight to Etherscan, bypassing the proxy entirely (ADR for 1.5.10).
 *
 * 🔒 Main-thread only (ADR-014) — same rule as `config/chains.ts`, same reason.
 */
import { EtherscanHistoryProvider, type ChainId, type HistoryProvider } from '@qnovaa/core';

/** The QNovaa history proxy base URL (Cloudflare Worker). Not a key — safe to bake into the build. */
function proxyUrl(): string | undefined {
  const raw = import.meta.env.VITE_HISTORY_PROXY_URL;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Builds a history provider for `chainId`.
 * - A non-empty `apiKey` (the user's own) → straight to Etherscan, no proxy (their key, their
 *   privacy trade — nothing of theirs touches our server).
 * - An empty `apiKey` + a configured proxy → keyless mode against the QNovaa proxy, which injects
 *   the shared key.
 * - An empty `apiKey` + NO proxy (unset `VITE_HISTORY_PROXY_URL`) → neither key nor proxy exists, so
 *   the provider fails closed with `no-key` and never touches the network.
 *
 * Throws `HistoryError('unsupported-chain')` for a chain we have no index for — deliberately at
 * construction, so an unsupported chain has no object that could send a request.
 *
 * Not memoised: the key can change in settings at any time, and a cached provider would keep
 * using a key the user just removed.
 */
export function historyProviderFor(chainId: ChainId, apiKey: string): HistoryProvider {
  if (apiKey !== '') {
    return new EtherscanHistoryProvider(chainId, { apiKey });
  }
  const base = proxyUrl();
  // 🔒 No proxy configured → do NOT claim keyless. `keyless` means "a proxy holds the key"; saying
  // it with no proxy suppresses the core's empty-key guard, sends a keyless request straight to
  // Etherscan, and surfaces "Etherscan rejected that API key" for a key the user never entered.
  // Falling through without it fails closed: the `no-key` notice, and zero network requests.
  if (base === undefined) {
    return new EtherscanHistoryProvider(chainId, { apiKey: '' });
  }
  return new EtherscanHistoryProvider(chainId, { apiKey: '', keyless: true, baseUrl: base });
}
