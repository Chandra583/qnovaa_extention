/**
 * Activity view model — merges the local outbound ledger with remote history (task 1.5.7).
 *
 * This lives in the shell, not core, because it depends on `PendingTx`, which is a shell type
 * (the ledger's storage shape). Core stays generic (`HistoryTx`) and knows nothing about how
 * this app persists its sends.
 *
 * The two sources overlap: a tx we broadcast appears in OUR ledger immediately and in the
 * explorer's index once mined. Same hash, two rows, unless we merge them.
 */
import { deriveDirection, formatAmount, NATIVE_DECIMALS, type ChainId, type HistoryTx, type TxDirection } from '@qnovaa/core';
import type { PendingTx } from './ledger';

/** One row as the activity list renders it. */
export interface ActivityItem {
  readonly hash: string;
  readonly chainId: ChainId;
  readonly direction: TxDirection;
  /** Human amount, NO sign — the sign is rendered from `direction`, so it lives in one place. */
  readonly label: string;
  /** The other party: `to` when we sent, `from` when we received. */
  readonly counterparty: string;
  readonly status: 'pending' | 'confirmed' | 'failed';
  /** ms epoch — block time when known, else when we broadcast it. */
  readonly at: number;
  readonly source: 'local' | 'remote';
}

function fromRemote(tx: HistoryTx, nativeSymbol: string): ActivityItem {
  return {
    hash: tx.hash,
    chainId: tx.chainId,
    direction: tx.direction,
    label: `${formatAmount(tx.valueWei, NATIVE_DECIMALS)} ${nativeSymbol}`,
    counterparty: tx.direction === 'in' ? tx.from : tx.to,
    status: tx.status,
    at: tx.timestampMs,
    source: 'remote',
  };
}

function fromLocal(tx: PendingTx, address: string): ActivityItem {
  const direction = deriveDirection(tx.from, tx.to, address);
  return {
    hash: tx.hash,
    chainId: tx.chainId,
    direction,
    label: tx.label,
    counterparty: direction === 'in' ? tx.from : tx.to,
    status: tx.status,
    at: tx.submittedAt,
    source: 'local',
  };
}

/**
 * Merges both sources into one ordered list.
 *
 * 🔒 THE NEVER-BLANK GUARANTEE IS STRUCTURAL: every remote failure path passes `remote = []`,
 * and this function then returns every local row unchanged. The list cannot be emptied by a
 * network problem, because there is no code path in which remote data removes a local row.
 *
 * @param address the account we are viewing; decides which way each transfer points.
 */
export function toActivity(
  pending: readonly PendingTx[],
  remote: readonly HistoryTx[],
  address: string,
  nativeSymbol: string,
): ActivityItem[] {
  const byHash = new Map<string, ActivityItem>();

  // Remote first: it is authoritative for block time and mined status.
  for (const tx of remote) {
    // 🔒 Drop third-party zero-value contract calls (approvals, spam) — they are not transfers,
    // and an activity list that shows them is noise. Our OWN token sends are also zero-value
    // natively, but they survive: the loop below re-adds them from the ledger, with a real label.
    if (tx.valueWei === 0n) {
      continue;
    }
    byHash.set(tx.hash.toLowerCase(), fromRemote(tx, nativeSymbol));
  }

  for (const tx of pending) {
    const key = tx.hash.toLowerCase();
    const remoteItem = byHash.get(key);
    if (remoteItem) {
      // 🔒 THE LOCAL LABEL WINS. `txlist` only reports NATIVE value, which is 0 for a BEP-20
      // send — taking the remote label would silently turn "25 USDT" into "0 tBNB" and regress
      // 1.5.6. Keep the remote block time and status (they are real), keep our label.
      byHash.set(key, { ...remoteItem, label: tx.label, source: 'local' });
      continue;
    }
    // Not in the index: still in the mempool, or the feature is off. Either way it is ours and
    // it must show — this is what keeps a just-sent tx visible.
    byHash.set(key, fromLocal(tx, address));
  }

  return [...byHash.values()].sort((a, b) => {
    // 🔒 Tiebreak on hash: two txs in the same block share a timestamp, and an unstable sort
    // would let them swap places between renders while the user is reading the list.
    if (b.at !== a.at) {
      return b.at - a.at;
    }
    return a.hash.localeCompare(b.hash);
  });
}
