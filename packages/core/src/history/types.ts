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

/**
 * One historical BEP-20 token transfer (task 1.5.8), from Etherscan's `tokentx` index.
 *
 * 🔒 Distinct from `HistoryTx` on purpose. Two truths make a shared type a lie:
 *   1. VALUE IS NOT WEI. It is in the token's OWN base units, scaled by `tokenDecimals` — which
 *      varies per token (BSC stablecoins are 18, but a token may be anything). Calling it `valueWei`
 *      and reusing `NATIVE_DECIMALS` to format it would misprice every non-18-decimal token.
 *   2. THE METADATA IS UNTRUSTED. `tokenSymbol`, `tokenDecimals`, and `tokenAddress` come from an
 *      arbitrary contract the sender chose — a scam airdrop can put anything here. The parser bounds
 *      and validates them; downstream code must still treat the symbol as a display string, never a
 *      trust signal (a token calling itself "BNB" is not BNB).
 */
export interface TokenTransferTx {
  readonly hash: string;
  readonly chainId: ChainId;
  /** Lowercased. */
  readonly from: string;
  /** Lowercased. */
  readonly to: string;
  /** 🔒 In the token's base units, at `tokenDecimals`. `bigint` — rules.md §1 bans float value math. */
  readonly value: bigint;
  /** The token contract, lowercased. A transfer with no contract is not a token transfer. */
  readonly tokenAddress: string;
  /** 🔒 Untrusted display symbol from the contract. Bounded in length; never a trust signal. */
  readonly tokenSymbol: string;
  /** 🔒 The token's decimals, validated to [0, 36] like `fetchToken` — a bad value drops the row. */
  readonly tokenDecimals: number;
  readonly nonce: number;
  readonly blockNumber: number;
  readonly timestampMs: number;
  readonly direction: TxDirection;
  /**
   * Always `confirmed`. A `Transfer` event exists ONLY for a mined, successful tx — a reverted tx
   * emits no log, so it never appears in `tokentx`. There is no failed token-transfer row.
   */
  readonly status: 'confirmed';
}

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
   * are fetched separately by `listTokenTransfers` (task 1.5.8).
   */
  listNativeTransfers(query: HistoryQuery): Promise<readonly HistoryTx[]>;
  /**
   * Incoming/outgoing BEP-20 transfers (task 1.5.8), via `action=tokentx`. A user who RECEIVES a
   * token needs this — a token transfer is a contract event, invisible to `txlist`. Rows carry
   * untrusted, per-token metadata (see `TokenTransferTx`).
   */
  listTokenTransfers(query: HistoryQuery): Promise<readonly TokenTransferTx[]>;
}
