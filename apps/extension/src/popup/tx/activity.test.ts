/**
 * Activity view model — the local/remote merge (phases.md 1.5.7.3).
 * 🔒 Two invariants carry real weight here: a remote failure can never blank the local ledger,
 * and the local label always wins (txlist only knows native value — a BEP-20 send reads 0).
 */
import { describe, expect, it } from 'vitest';
import type { HistoryTx } from '@qnovaa/core';
import { toActivity } from './activity';
import type { PendingTx } from './ledger';

const ME = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const OTHER = '0x2222222222222222222222222222222222222222';

function local(over: Partial<PendingTx> = {}): PendingTx {
  return {
    hash: '0xsent',
    chainId: 97,
    from: ME,
    to: OTHER,
    nonce: 1,
    valueWei: '100000000000000000',
    label: '0.1 tBNB',
    submittedAt: 1_752_600_000_000,
    status: 'pending',
    ...over,
  };
}

function remote(over: Partial<HistoryTx> = {}): HistoryTx {
  return {
    hash: '0xrecv',
    chainId: 97,
    from: OTHER.toLowerCase(),
    to: ME.toLowerCase(),
    valueWei: 5_000_000_000_000_000n,
    nonce: 3,
    blockNumber: 42,
    timestampMs: 1_752_600_500_000,
    direction: 'in',
    status: 'confirmed',
    ...over,
  };
}

describe('toActivity', () => {
  it('🔒 a remote failure NEVER blanks the ledger — remote:[] returns every local row', () => {
    const pending = [local({ hash: '0xa' }), local({ hash: '0xb' })];
    const items = toActivity(pending, [], ME, 'tBNB');
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.source === 'local')).toBe(true);
  });

  it('shows an incoming transfer the wallet never sent — the whole point of 1.5.7', () => {
    const [item] = toActivity([], [remote()], ME, 'tBNB');
    expect(item?.direction).toBe('in');
    expect(item?.label).toBe('0.005 tBNB');
    expect(item?.counterparty).toBe(OTHER.toLowerCase());
    expect(item?.source).toBe('remote');
  });

  it('dedupes: a tx we sent AND the explorer indexed is ONE row, not two', () => {
    const pending = [local({ hash: '0xdup' })];
    const indexed = [remote({ hash: '0xdup', from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' })];
    const items = toActivity(pending, indexed, ME, 'tBNB');
    expect(items).toHaveLength(1);
  });

  it('dedupes case-insensitively — explorers lowercase hashes, we may not', () => {
    const pending = [local({ hash: '0xABCDEF' })];
    const indexed = [remote({ hash: '0xabcdef', direction: 'out', from: ME.toLowerCase() })];
    expect(toActivity(pending, indexed, ME, 'tBNB')).toHaveLength(1);
  });

  it('🔒 THE LOCAL LABEL WINS: a BEP-20 send is native-value 0, so remote would say "0 tBNB"', () => {
    const pending = [local({ hash: '0xtoken', valueWei: '0', label: '25 USDT' })];
    const indexed = [
      remote({ hash: '0xtoken', valueWei: 0n, from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' }),
    ];
    const [item] = toActivity(pending, indexed, ME, 'tBNB');
    expect(item?.label, 'a token send was relabelled with its native value').toBe('25 USDT');
  });

  it('keeps remote block time and status on a merged row — they are the real ones', () => {
    const pending = [local({ hash: '0xdup', status: 'pending', submittedAt: 1_000 })];
    const indexed = [
      remote({ hash: '0xdup', status: 'confirmed', timestampMs: 9_999, from: ME.toLowerCase(), direction: 'out' }),
    ];
    const [item] = toActivity(pending, indexed, ME, 'tBNB');
    expect(item?.status).toBe('confirmed');
    expect(item?.at).toBe(9_999);
  });

  it('keeps a just-broadcast tx visible — the mempool is not in any explorer index', () => {
    const items = toActivity([local({ hash: '0xfresh' })], [remote()], ME, 'tBNB');
    expect(items.map((i) => i.hash)).toContain('0xfresh');
    expect(items.find((i) => i.hash === '0xfresh')?.status).toBe('pending');
  });

  it('drops third-party zero-value contract calls — an approval is not a transfer', () => {
    const noise = remote({ hash: '0xnoise', valueWei: 0n, direction: 'in' });
    expect(toActivity([], [noise], ME, 'tBNB')).toHaveLength(0);
  });

  it('derives direction for a local row without a stored direction field', () => {
    const [out] = toActivity([local({ from: ME, to: OTHER })], [], ME, 'tBNB');
    expect(out?.direction).toBe('out');
    const [self] = toActivity([local({ hash: '0xself', from: ME, to: ME })], [], ME, 'tBNB');
    expect(self?.direction).toBe('self');
  });

  it('sorts newest first', () => {
    const items = toActivity(
      [local({ hash: '0xold', submittedAt: 1_000 })],
      [remote({ hash: '0xnew', timestampMs: 2_000 })],
      ME,
      'tBNB',
    );
    expect(items.map((i) => i.hash)).toEqual(['0xnew', '0xold']);
  });

  it('🔒 sorts stably on equal timestamps — same-block txs must not swap between renders', () => {
    const a = remote({ hash: '0xaaa', timestampMs: 5_000 });
    const b = remote({ hash: '0xbbb', timestampMs: 5_000 });
    const first = toActivity([], [a, b], ME, 'tBNB').map((i) => i.hash);
    const second = toActivity([], [b, a], ME, 'tBNB').map((i) => i.hash);
    expect(first).toEqual(second);
  });
});
