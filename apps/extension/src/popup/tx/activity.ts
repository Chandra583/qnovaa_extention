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
import {
  deriveDirection,
  formatAmount,
  NATIVE_DECIMALS,
  type ChainId,
  type HistoryTx,
  type TokenTransferTx,
  type TxDirection,
} from '@qnovaa/core';
import { chainConfig } from '../../config/chains';
import type { PendingTx } from './ledger';

/** One row as the activity list renders it. */
export interface ActivityItem {
  /**
   * Stable, UNIQUE render key. Not the hash: one tx hash can now carry several rows (a native
   * transfer plus token transfers, or two different tokens in one tx — task 1.5.8), and a hash used
   * as a React key would collide and drop rows. `id` is the merge key; the hash still lives below.
   */
  readonly id: string;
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
  /**
   * Human native-coin gas fee paid (e.g. "0.000021 tBNB"), set ONLY for our own outgoing sends
   * once mined. Always native currency — even a token send pays gas in the native coin. Undefined
   * while pending, for received rows, and for rows written before gas capture existed.
   */
  readonly fee?: string;
}

/** Everything but the merge key — assigned by `toActivity` when the row goes into the map. */
type Row = Omit<ActivityItem, 'id'>;

function fromRemote(tx: HistoryTx): Row {
  // Native symbol comes from the ROW's own chain — the list is now multi-chain (1.5.10), so a
  // single global symbol would mislabel an ETH or POL transfer as tBNB.
  return {
    hash: tx.hash,
    chainId: tx.chainId,
    direction: tx.direction,
    label: `${formatAmount(tx.valueWei, NATIVE_DECIMALS)} ${chainConfig(tx.chainId).nativeSymbol}`,
    counterparty: tx.direction === 'in' ? tx.from : tx.to,
    status: tx.status,
    at: tx.timestampMs,
    source: 'remote',
  };
}

/**
 * A BEP-20 transfer row (task 1.5.8). 🔒 Formatted at the TOKEN'S OWN decimals — never
 * `NATIVE_DECIMALS` — and labelled with the token's (untrusted) symbol, which React escapes on render.
 */
function fromRemoteToken(tx: TokenTransferTx): Row {
  return {
    hash: tx.hash,
    chainId: tx.chainId,
    direction: tx.direction,
    label: `${formatAmount(tx.value, tx.tokenDecimals)} ${tx.tokenSymbol}`,
    counterparty: tx.direction === 'in' ? tx.from : tx.to,
    status: tx.status,
    at: tx.timestampMs,
    source: 'remote',
  };
}

function fromLocal(tx: PendingTx, address: string): Row {
  const direction = deriveDirection(tx.from, tx.to, address);
  // Fee = gasUsed × gasPrice, in the row's native coin. Only knowable for our OWN sends, and only
  // once mined (gasUsed arrives with the receipt at reconcile). Both fields optional → guard both.
  let fee: string | undefined;
  if (direction === 'out' && tx.gasUsedWei !== undefined && tx.gasPriceWei !== undefined) {
    const feeWei = BigInt(tx.gasUsedWei) * BigInt(tx.gasPriceWei);
    fee = `${formatAmount(feeWei, NATIVE_DECIMALS)} ${chainConfig(tx.chainId).nativeSymbol}`;
  }
  return {
    hash: tx.hash,
    chainId: tx.chainId,
    direction,
    label: tx.label,
    counterparty: direction === 'in' ? tx.from : tx.to,
    status: tx.status,
    at: tx.submittedAt,
    source: 'local',
    ...(fee !== undefined ? { fee } : {}),
  };
}

/**
 * Merges the three sources — local ledger, remote native transfers, remote BEP-20 transfers — into
 * one ordered list (task 1.5.7 + 1.5.8).
 *
 * 🔒 THE NEVER-BLANK GUARANTEE IS STRUCTURAL: every remote failure path passes `remote = []` and
 * `tokens = []`, and this function then returns every local row unchanged. The list cannot be
 * emptied by a network problem, because no code path lets remote data remove a local row.
 *
 * Keying: native + local rows key on the lowercased HASH (one native transfer per tx). Token rows
 * key on `hash#tokenAddress`, so two DIFFERENT tokens moved in one tx both show — a hash-only key
 * would collapse them. That is also why `ActivityItem` carries an `id`: the hash is no longer unique.
 *
 * @param address the account we are viewing; decides which way each transfer points.
 */
export function toActivity(
  pending: readonly PendingTx[],
  remote: readonly HistoryTx[],
  tokens: readonly TokenTransferTx[],
  address: string,
): ActivityItem[] {
  const byKey = new Map<string, ActivityItem>();
  const set = (key: string, row: Row): void => {
    byKey.set(key, { ...row, id: key });
  };

  // 🔒 Hashes we already own locally. A token row whose hash is in here is OUR OWN send — the
  // ledger already holds it with the real label, so the remote duplicate is skipped below.
  const localHashes = new Set(pending.map((t) => t.hash.toLowerCase()));

  // Remote native first: authoritative for block time and mined status.
  for (const tx of remote) {
    // 🔒 Drop third-party zero-value contract calls (approvals, spam) — not transfers. Our OWN
    // token sends are also zero native-value, but they survive: the ledger loop re-adds them.
    if (tx.valueWei === 0n) {
      continue;
    }
    set(tx.hash.toLowerCase(), fromRemote(tx));
  }

  // Remote BEP-20 transfers (task 1.5.8).
  for (const tx of tokens) {
    // 🔒 A zero-value token "transfer" carries nothing and is a known airdrop-spam shape — drop it.
    if (tx.value === 0n) {
      continue;
    }
    const hash = tx.hash.toLowerCase();
    // 🔒 THE LOCAL LABEL WINS, again: a token send we made is in the ledger with "25 USDT". The
    // remote token row is the same event — skip it entirely so the local row (added below) stands.
    if (localHashes.has(hash)) {
      continue;
    }
    set(`${hash}#${tx.tokenAddress}`, fromRemoteToken(tx));
  }

  for (const tx of pending) {
    const key = tx.hash.toLowerCase();
    const local = fromLocal(tx, address);
    const remoteItem = byKey.get(key);
    if (remoteItem) {
      // 🔒 THE LOCAL LABEL WINS. `txlist` only reports NATIVE value, which is 0 for a BEP-20
      // send — taking the remote label would silently turn "25 USDT" into "0 tBNB" and regress
      // 1.5.6. Keep the remote block time and status (they are real), keep our label AND our fee.
      byKey.set(key, {
        ...remoteItem,
        label: local.label,
        source: 'local',
        ...(local.fee !== undefined ? { fee: local.fee } : {}),
      });
      continue;
    }
    // Not in the index: still in the mempool, or the feature is off. Either way it is ours and
    // it must show — this is what keeps a just-sent tx visible.
    set(key, local);
  }

  return [...byKey.values()].sort((a, b) => {
    // 🔒 Tiebreak on id (unique): two txs in the same block share a timestamp, and an unstable sort
    // would let them swap places between renders while the user is reading the list.
    if (b.at !== a.at) {
      return b.at - a.at;
    }
    return a.id.localeCompare(b.id);
  });
}
