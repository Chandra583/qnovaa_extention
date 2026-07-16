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
import { HistoryError, type ChainId, type HistoryErrorCode, type HistoryProvider, type HistoryTx } from '@qnovaa/core';
import { isHistoryConfigured, type HistorySettings } from '../settings/history-settings';

/** How many rows to ask for. One popup session's worth — the local ledger is the durable half. */
const HISTORY_LIMIT = 25;

export interface RemoteHistory {
  readonly txs: readonly HistoryTx[];
  /** null = nothing went wrong (including the legitimate "off" and "empty history" cases). */
  readonly error: HistoryErrorCode | null;
}

const NOTHING: RemoteHistory = { txs: [], error: null };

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
  // 🔒 THE GATE. Off, or no key ⇒ we do not even build a provider. Note this returns a null
  // error for the plain "off" case: being off is not a failure, and must not raise a notice.
  if (!settings.enabled) {
    return NOTHING;
  }
  if (!isHistoryConfigured(settings)) {
    return { txs: [], error: 'no-key' };
  }

  try {
    const provider = providerFactory(chainId, settings.apiKey);
    const txs = await provider.listNativeTransfers({ chainId, address, limit: HISTORY_LIMIT });
    return { txs, error: null };
  } catch (error) {
    // 🔒 Map to a code and drop everything else on the floor. An unknown error is NOT re-thrown
    // and NOT stringified: the only exceptions that can arrive here were built near a URL that
    // carries the user's key, and none of that may reach a component or a log.
    return { txs: [], error: error instanceof HistoryError ? error.code : 'unavailable' };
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
