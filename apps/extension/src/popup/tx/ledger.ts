/**
 * Pending-transaction ledger + nonce management (task 1.5.3.3).
 *
 * 🔒 rules.md: the nonce comes from the pending-tx ledger, NOT a raw `getTransactionCount` at send
 * time. Two sends fired back-to-back would otherwise both read the same on-chain count and collide
 * on a nonce — one silently replaces the other. The ledger tracks what we've broadcast but not yet
 * seen confirmed, so the next nonce is `max(on-chain pending, highest local pending + 1)`.
 *
 * All persisted via the StorageAdapter (one JSON key). 🔒 Public data only — hashes, nonces,
 * addresses; never key material.
 */
import type { RpcProvider, StorageAdapter, TxReceipt } from '@qnovaa/core';

const LEDGER_KEY = 'qnovaa.tx.pending.v1';

/** One broadcast transaction we are still watching. */
export interface PendingTx {
  readonly hash: string;
  readonly chainId: number;
  readonly from: string;
  readonly nonce: number;
  readonly to: string;
  /** Native value in wei, as a decimal string (JSON can't hold bigint). */
  readonly valueWei: string;
  /** ms epoch when we broadcast it. Passed in — never generated here (deterministic under test). */
  readonly submittedAt: number;
  readonly status: 'pending' | 'confirmed' | 'failed';
}

type Ledger = Record<string, PendingTx>; // keyed by hash

async function read(storage: StorageAdapter): Promise<Ledger> {
  const raw = await storage.get(LEDGER_KEY);
  return raw === null ? {} : (JSON.parse(raw) as Ledger);
}

async function write(storage: StorageAdapter, ledger: Ledger): Promise<void> {
  await storage.set(LEDGER_KEY, JSON.stringify(ledger));
}

/** All tracked transactions, newest first. */
export async function listPending(storage: StorageAdapter): Promise<PendingTx[]> {
  const ledger = await read(storage);
  return Object.values(ledger).sort((a, b) => b.submittedAt - a.submittedAt);
}

/** Records a freshly broadcast transaction. */
export async function recordPending(storage: StorageAdapter, tx: PendingTx): Promise<void> {
  const ledger = await read(storage);
  ledger[tx.hash] = tx;
  await write(storage, ledger);
}

/**
 * The next nonce to use for `from` on `chainId`.
 * 🔒 max(on-chain pending count, highest local still-pending nonce + 1) — the ledger is what makes
 * rapid sends collision-safe.
 */
export async function nextNonce(
  storage: StorageAdapter,
  rpc: RpcProvider,
  from: string,
  chainId: number,
): Promise<number> {
  const onChain = await rpc.getTransactionCount(from, 'pending');
  const ledger = await read(storage);
  let localMax = -1;
  for (const tx of Object.values(ledger)) {
    if (tx.chainId === chainId && tx.from === from && tx.status === 'pending') {
      localMax = Math.max(localMax, tx.nonce);
    }
  }
  return Math.max(onChain, localMax + 1);
}

/**
 * Reconciles every pending tx against the chain (called on popup open + while open). Confirmed or
 * reverted txs are marked; the return is the updated list for the UI.
 */
export async function reconcile(
  storage: StorageAdapter,
  providerFor: (chainId: number) => RpcProvider,
): Promise<PendingTx[]> {
  const ledger = await read(storage);
  let changed = false;
  for (const tx of Object.values(ledger)) {
    if (tx.status !== 'pending') {
      continue;
    }
    let receipt: TxReceipt | null;
    try {
      receipt = await providerFor(tx.chainId).getTransactionReceipt(tx.hash);
    } catch {
      receipt = null; // transient RPC failure — leave it pending, retry next reconcile
    }
    if (receipt) {
      ledger[tx.hash] = { ...tx, status: receipt.status === 1 ? 'confirmed' : 'failed' };
      changed = true;
    }
  }
  if (changed) {
    await write(storage, ledger);
  }
  return Object.values(ledger).sort((a, b) => b.submittedAt - a.submittedAt);
}
