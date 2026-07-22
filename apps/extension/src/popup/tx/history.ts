/**
 * The remote-history gate (task 1.5.7).
 *
 * This module exists so that "the feature is off ⇒ nothing reaches the network" is a STRUCTURAL
 * fact with one enforcement point, rather than a promise spread across a component. When the
 * feature is off, `providerFactory` is never called — so there is no provider, so there is no
 * request. A unit test asserts exactly that, at this seam.
 *
 * 🔒 `fetchRemoteHistory` NEVER throws. Every failure resolves to `{txs: [], error}`, which is
 * what makes the never-blank guarantee structural downstream: `toActivity(pending, [])` still
 * returns every local row. A history failure can degrade the list; it can never empty it.
 */
import {
  HistoryError,
  type ChainId,
  type HistoryErrorCode,
  type HistoryProvider,
  type HistoryTx,
  type TokenTransferTx,
} from '@qnovaa/core';
import { isHistoryConfigured, type HistorySettings } from '../settings/history-settings';

/** How many rows to ask for. One popup session's worth — the local ledger is the durable half. */
const HISTORY_LIMIT = 25;

export interface RemoteHistory {
  /** Native transfers (task 1.5.7). */
  readonly txs: readonly HistoryTx[];
  /** BEP-20 transfers (task 1.5.8). */
  readonly tokens: readonly TokenTransferTx[];
  /** null = nothing went wrong (including the legitimate "off" and "empty history" cases). */
  readonly error: HistoryErrorCode | null;
}

const NOTHING: RemoteHistory = { txs: [], tokens: [], error: null };

/**
 * Fetches remote history if — and only if — the user turned it on and supplied a key.
 *
 * @param providerFactory injected so the "never called when disabled" invariant is testable.
 */
export async function fetchRemoteHistory(
  settings: HistorySettings,
  providerFactory: (chainId: ChainId, apiKey: string) => HistoryProvider,
  chainId: ChainId,
  address: string,
): Promise<RemoteHistory> {
  // 🔒 THE GATE. Off ⇒ we do not even build a provider, so nothing reaches the network (the
  // privacy off-switch; a unit test asserts the factory is never called here). Being off is not a
  // failure, so the error is null. When ON, we always build a provider — keyless via the proxy, or
  // direct with the user's own key (1.5.10). `isHistoryConfigured` now means simply "enabled".
  if (!isHistoryConfigured(settings)) {
    return NOTHING;
  }

  try {
    const provider = providerFactory(chainId, settings.apiKey);
    const query = { chainId, address, limit: HISTORY_LIMIT };
    // 🔒 Both calls, together: native and BEP-20 are two indexes of the same account. `Promise.all`
    // means either failing fails the pair — deliberate. They share one key and one endpoint, so a
    // real failure (bad key, rate limit) hits both anyway, and the never-blank guarantee holds
    // regardless: on ANY failure both arrays are [] and every LOCAL row still renders downstream.
    const [txs, tokens] = await Promise.all([
      provider.listNativeTransfers(query),
      provider.listTokenTransfers(query),
    ]);
    return { txs, tokens, error: null };
  } catch (error) {
    // 🔒 Map to a code and drop everything else on the floor. An unknown error is NOT re-thrown
    // and NOT stringified: the only exceptions that can arrive here were built near a URL that
    // carries the user's key, and none of that may reach a component or a log.
    return { txs: [], tokens: [], error: error instanceof HistoryError ? error.code : 'unavailable' };
  }
}

/**
 * Should we stop asking for the rest of this popup session?
 * A popup lives seconds to minutes. Retrying a bad key inside that window cannot help — the key
 * will not fix itself — and retrying a rate limit just burns more of the user's quota.
 */
export function isTerminal(error: HistoryErrorCode | null): boolean {
  return error !== null;
}
