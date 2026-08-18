/**
 * Pending-tx ledger + nonce management (phases.md 1.5.3.3).
 * 🔒 The nonce comes from the ledger, not a raw count — so two rapid sends can't collide. These
 * tests pin that, plus reconcile marking confirmed/failed.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { RpcProvider, StorageAdapter, TxReceipt } from '@qnovaa/core';
import { clearLedger, listPending, nextNonce, recordPending, reconcile, type PendingTx } from './ledger';

/** In-memory StorageAdapter for tests. */
function memStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
}

const FROM = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

function pending(hash: string, nonce: number, status: 'pending' | 'confirmed' = 'pending'): PendingTx {
  return { hash, chainId: 97, from: FROM, nonce, to: TO, valueWei: '1', label: '0.001 tBNB', submittedAt: nonce, status };
}

function rpc(overrides: Partial<RpcProvider>): RpcProvider {
  return {
    chainId: 97,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    call: async () => '0x',
    getCode: async () => '0xdeadbeef',
    estimateGas: async () => 21_000n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
    ...overrides,
  };
}

describe('nonce management', () => {
  let storage: StorageAdapter;
  beforeEach(() => {
    storage = memStorage();
  });

  it('uses the on-chain pending count when the ledger is empty', async () => {
    const n = await nextNonce(storage, rpc({ getTransactionCount: async () => 5 }), FROM, 97);
    expect(n).toBe(5);
  });

  it('🔒 advances past a locally-pending nonce the node has not counted yet (rapid send)', async () => {
    // The node still reports 5, but we already broadcast nonce 5 a moment ago. The next send must
    // be 6, or the two collide and one silently replaces the other.
    await recordPending(storage, pending('0xaaa', 5));
    const n = await nextNonce(storage, rpc({ getTransactionCount: async () => 5 }), FROM, 97);
    expect(n).toBe(6);
  });

  it('takes the max of chain and ledger', async () => {
    await recordPending(storage, pending('0xaaa', 3));
    const n = await nextNonce(storage, rpc({ getTransactionCount: async () => 7 }), FROM, 97);
    expect(n).toBe(7); // chain is ahead (ledger stale) → trust the chain
  });

  it('ignores confirmed txs and other accounts when computing the next nonce', async () => {
    await recordPending(storage, pending('0xaaa', 9, 'confirmed'));
    const n = await nextNonce(storage, rpc({ getTransactionCount: async () => 4 }), FROM, 97);
    expect(n).toBe(4); // the confirmed nonce-9 doesn't push us to 10
  });
});

describe('reconcile', () => {
  it('marks a mined tx confirmed and a reverted tx failed', async () => {
    const storage = memStorage();
    await recordPending(storage, pending('0xok', 0));
    await recordPending(storage, pending('0xbad', 1));

    const receipts: Record<string, TxReceipt> = {
      '0xok': { hash: '0xok', status: 1, blockNumber: 1, gasUsed: 21_000n },
      '0xbad': { hash: '0xbad', status: 0, blockNumber: 1, gasUsed: 21_000n },
    };
    const providerFor = () => rpc({ getTransactionReceipt: async (h) => receipts[h] ?? null });

    const list = await reconcile(storage, providerFor, FROM);
    expect(list.find((t) => t.hash === '0xok')?.status).toBe('confirmed');
    expect(list.find((t) => t.hash === '0xbad')?.status).toBe('failed');
    // 1.5.9: reconcile captures gasUsed from the receipt (it used to discard it) so the activity
    // list can show the fee paid. Even a reverted tx burns gas, so '0xbad' carries it too.
    expect(list.find((t) => t.hash === '0xok')?.gasUsedWei).toBe('21000');
    expect(list.find((t) => t.hash === '0xbad')?.gasUsedWei).toBe('21000');
  });

  it('1.5.9: gasPriceWei recorded at send survives to reconcile, giving fee = gasUsed × gasPrice', async () => {
    const storage = memStorage();
    await recordPending(storage, { ...pending('0xfee', 0), gasPriceWei: '1000000000' });
    const receipt: TxReceipt = { hash: '0xfee', status: 1, blockNumber: 1, gasUsed: 21_000n };
    const providerFor = () => rpc({ getTransactionReceipt: async () => receipt });
    const [row] = await reconcile(storage, providerFor, FROM);
    expect(row?.gasPriceWei).toBe('1000000000');
    expect(row?.gasUsedWei).toBe('21000');
  });

  it('leaves a still-pending tx alone on a transient RPC failure', async () => {
    const storage = memStorage();
    await recordPending(storage, pending('0xpending', 0));
    const providerFor = () =>
      rpc({
        getTransactionReceipt: async () => {
          throw new Error('rpc down');
        },
      });
    const list = await reconcile(storage, providerFor, FROM);
    expect(list[0]?.status).toBe('pending');
  });

  it('lists newest first', async () => {
    const storage = memStorage();
    await recordPending(storage, pending('0xold', 0));
    await recordPending(storage, pending('0xnew', 5));
    const list = await listPending(storage, FROM);
    expect(list.map((t) => t.hash)).toEqual(['0xnew', '0xold']);
  });
});

/**
 * 🔒 THE REPORTED BUG (founder, 2026-07-28): create a new wallet, send ONE transaction, and the
 * Activity list also showed two sends belonging to the PREVIOUS account — rendered as this
 * account's own outgoing money, because `deriveDirection` falls through to 'out' when neither
 * party matches. The ledger is one device-wide key; nothing filtered it by account.
 */
describe('🔒 ledger is scoped to ONE account', () => {
  const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

  function fromAccount(hash: string, account: string, nonce = 0): PendingTx {
    return { ...pending(hash, nonce), from: account };
  }

  it('listPending returns ONLY this account — never a previous wallet\'s sends', async () => {
    const storage = memStorage();
    await recordPending(storage, fromAccount('0xmine', FROM));
    await recordPending(storage, fromAccount('0xtheirs', OTHER, 1));
    await recordPending(storage, fromAccount('0xtheirs2', OTHER, 2));

    const list = await listPending(storage, FROM);
    expect(list.map((t) => t.hash)).toEqual(['0xmine']);
  });

  it('reconcile returns ONLY this account, and does not poll for foreign receipts', async () => {
    const storage = memStorage();
    await recordPending(storage, fromAccount('0xmine', FROM));
    await recordPending(storage, fromAccount('0xtheirs', OTHER, 1));

    const asked: string[] = [];
    const providerFor = () =>
      rpc({
        getTransactionReceipt: async (h) => {
          asked.push(h);
          return { hash: h, status: 1, blockNumber: 1, gasUsed: 21_000n };
        },
      });

    const list = await reconcile(storage, providerFor, FROM);
    expect(list.map((t) => t.hash)).toEqual(['0xmine']);
    // Not just filtered on the way out — never asked. Polling forever for a wallet the user no
    // longer holds is waste, and it is how a "harmless" filter regresses into a display bug again.
    expect(asked).toEqual(['0xmine']);
  });

  it('🔒 matches case-insensitively — checksummed and lowercase are the SAME account', async () => {
    // The trap: `tx.from` is stored EIP-55 checksummed. A strict === against a lowercase address
    // would hide the user's own send, which reads as "my transaction vanished".
    const storage = memStorage();
    await recordPending(storage, fromAccount('0xmine', FROM));

    expect((await listPending(storage, FROM.toLowerCase())).map((t) => t.hash)).toEqual(['0xmine']);
    expect((await listPending(storage, FROM.toUpperCase().replace('0X', '0x'))).map((t) => t.hash)).toEqual([
      '0xmine',
    ]);
  });

  it('🔒 nextNonce still counts our own row when the caller passes a different case', async () => {
    // Same trap, worse consequence: a missed local row hands back a nonce already in flight, and
    // the second send silently replaces the first.
    const storage = memStorage();
    await recordPending(storage, fromAccount('0xaaa', FROM, 5));
    const n = await nextNonce(storage, rpc({ getTransactionCount: async () => 5 }), FROM.toLowerCase(), 97);
    expect(n).toBe(6);
  });

  it('🔒 clearLedger removes EVERY account\'s rows — a wiped device keeps no send history', async () => {
    const storage = memStorage();
    await recordPending(storage, fromAccount('0xmine', FROM));
    await recordPending(storage, fromAccount('0xtheirs', OTHER, 1));

    await clearLedger(storage);

    expect(await listPending(storage, FROM)).toEqual([]);
    expect(await listPending(storage, OTHER)).toEqual([]);
    // 🔒 The key itself is gone, not just emptied — storage must hold no trace of the prior holder.
    expect(await storage.get('qnovaa.tx.pending.v1')).toBeNull();
  });
});
