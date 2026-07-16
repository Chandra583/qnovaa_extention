/**
 * Incoming/outgoing transfer history types (task 1.5.7).
 *
 * 🔒 Main-thread only (ADR-014) — like `rpc/`, this is a network client, and the crypto worker
 * must never contain one. Every value here is PUBLIC chain data: hashes, addresses, amounts.
 * No key material passes through this module, and none may ever be added to it.
 */
import type { ChainId } from '../chains/registry';

/**
 * Which way the value moved, relative to the account we asked about.
 * `self` is a send to your own address — it is neither a gain nor a loss, and rendering it
 * as either is a lie, so the UI gets to say "moved" instead.
 */
export type TxDirection = 'in' | 'out' | 'self';

/** One historical transfer, as reported by an explorer index and normalised for display. */
export interface HistoryTx {
  readonly hash: string;
  readonly chainId: ChainId;
  /** Lowercased — explorers are inconsistent about case, so we normalise once, here. */
  readonly from: string;
  /** Lowercased. Empty string for a contract creation (there is no recipient). */
  readonly to: string;
  /** 🔒 Native value in wei. `bigint` — rules.md §1 bans floating point in value math. */
  readonly valueWei: bigint;
  readonly nonce: number;
  readonly blockNumber: number;
  /** Block time in ms epoch. The explorer reports seconds; we convert at the parse edge. */
  readonly timestampMs: number;
  readonly direction: TxDirection;
  /** Mined outcome. There is no `pending` here — an unmined tx is not in an explorer index. */
  readonly status: 'confirmed' | 'failed';
}

/** One history lookup. `address` may be checksummed or not — the parser compares case-insensitively. */
export interface HistoryQuery {
  readonly chainId: ChainId;
  readonly address: string;
  /** Max rows to return, newest first. */
  readonly limit: number;
}

/**
 * The seam. One implementation today (Etherscan V2); a keyless or self-hosted indexer would
 * drop in here without touching the shell (see A7's revisit trigger).
 */
export interface HistoryProvider {
  readonly chainId: ChainId;
  /**
   * Native transfers only. 🔒 Native transfers emit NO logs, so `eth_getLogs` cannot see them —
   * an explorer's tx-list index is the only route. Token transfers DO emit `Transfer` events and
   * need a separate call (`action=tokentx`) — that is task 1.5.8, deliberately not bundled here.
   */
  listNativeTransfers(query: HistoryQuery): Promise<readonly HistoryTx[]>;
}
