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
import type { ChainId, RpcProvider, StorageAdapter, TxReceipt } from '@qnovaa/core';

const LEDGER_KEY = 'qnovaa.tx.pending.v1';

/** One broadcast transaction we are still watching. */
export interface PendingTx {
  readonly hash: string;
  readonly chainId: ChainId;
  readonly from: string;
  readonly nonce: number;
  readonly to: string;
  /** Native value in wei, as a decimal string (JSON can't hold bigint). 0 for a token send. */
  readonly valueWei: string;
  /** Human label of what was sent (e.g. "25 USDT" or "0.1 tBNB") — token amounts live in calldata,
   *  so this is captured at send time for the activity list. */
  readonly label: string;
  /** Gas price paid, decimal wei string, captured at send time (legacy type-0 pricing → this is
   *  the effective price). Optional: rows written before this field existed simply lack it. */
  readonly gasPriceWei?: string;
  /** Gas units actually used, decimal wei string, captured from the receipt once mined. Undefined
   *  while pending. Combined with gasPriceWei this gives the fee paid (gasUsed × gasPrice). */
  readonly gasUsedWei?: string;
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

/**
 * 🔒 Does this row belong to `address`? Case-insensitive, ALWAYS.
 *
 * `tx.from` is stored EIP-55 checksummed while callers may hold either form, and an exact `===`
 * would answer "no" for the same account. Getting this wrong in either direction is bad: strict
 * comparison hides your own sends, and no comparison at all shows you somebody else's.
 */
function belongsTo(tx: PendingTx, address: string): boolean {
  return tx.from.toLowerCase() === address.toLowerCase();
}

/**
 * This account's tracked transactions, newest first.
 *
 * 🔒 `address` IS REQUIRED, and that is the fix for the bug this signature used to have. The ledger
 * is ONE device-wide key holding every send this device ever broadcast — including sends from a
 * wallet that has since been wiped and replaced. Returning all of them made a freshly created
 * account display the previous account's history as its own: `deriveDirection` falls through to
 * 'out' when neither party matches, so foreign sends rendered as this wallet's own outgoing money.
 * Making the parameter required rather than optional is deliberate — an optional filter is a filter
 * somebody eventually forgets to pass.
 */
export async function listPending(storage: StorageAdapter, address: string): Promise<PendingTx[]> {
  const ledger = await read(storage);
  return Object.values(ledger)
    .filter((tx) => belongsTo(tx, address))
    .sort((a, b) => b.submittedAt - a.submittedAt);
}

/**
 * Drops the entire ledger — every account's rows.
 *
 * 🔒 Called on wipe. A wiped device must not keep the previous holder's transaction hashes,
 * counterparties, and amounts: that is a far sharper picture of them than the token chips
 * `clearTokens` already removes for exactly this reason (SECURITY.md A7/A8).
 */
export async function clearLedger(storage: StorageAdapter): Promise<void> {
  await storage.remove(LEDGER_KEY);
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
  chainId: ChainId,
): Promise<number> {
  const onChain = await rpc.getTransactionCount(from, 'pending');
  const ledger = await read(storage);
  let localMax = -1;
  for (const tx of Object.values(ledger)) {
    // 🔒 `belongsTo`, not `===`: a checksum-case mismatch here would MISS our own pending row and
    // hand back a nonce already in flight — the exact collision the ledger exists to prevent.
    if (tx.chainId === chainId && belongsTo(tx, from) && tx.status === 'pending') {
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
  providerFor: (chainId: ChainId) => RpcProvider,
  address: string,
): Promise<PendingTx[]> {
  const ledger = await read(storage);
  let changed = false;
  for (const tx of Object.values(ledger)) {
    // 🔒 Only THIS account's rows — same reason as `listPending`, plus one of its own: polling an
    // RPC forever for receipts belonging to a wallet the user no longer holds is pure waste.
    if (tx.status !== 'pending' || !belongsTo(tx, address)) {
      continue;
    }
    let receipt: TxReceipt | null;
    try {
      receipt = await providerFor(tx.chainId).getTransactionReceipt(tx.hash);
    } catch {
      receipt = null; // transient RPC failure — leave it pending, retry next reconcile
    }
    if (receipt) {
      // Capture gasUsed here — it is the ONLY moment we see it, and dropping it (as this used to)
      // is why the activity list could never show the fee paid. gasPrice was stored at send time.
      ledger[tx.hash] = {
        ...tx,
        status: receipt.status === 1 ? 'confirmed' : 'failed',
        gasUsedWei: receipt.gasUsed.toString(),
      };
      changed = true;
    }
  }
  if (changed) {
    await write(storage, ledger);
  }
  // 🔒 Filtered on the way out too — the write above persists every account's rows, but only this
  // account's may reach the UI.
  return Object.values(ledger)
    .filter((tx) => belongsTo(tx, address))
    .sort((a, b) => b.submittedAt - a.submittedAt);
}
