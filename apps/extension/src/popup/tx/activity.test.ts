/**
 * Activity view model — the local/remote merge (phases.md 1.5.7.3 + 1.5.8).
 * 🔒 Two invariants carry real weight here: a remote failure can never blank the local ledger,
 * and the local label always wins (txlist only knows native value — a BEP-20 send reads 0).
 */
import { describe, expect, it } from 'vitest';
import type { HistoryTx, TokenTransferTx } from '@qnovaa/core';
import { toActivity } from './activity';
import type { PendingTx } from './ledger';

const ME = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const OTHER = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x55d398326f99059ff775485246999027b3197955';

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

function token(over: Partial<TokenTransferTx> = {}): TokenTransferTx {
  return {
    hash: '0xtok',
    chainId: 97,
    from: OTHER.toLowerCase(),
    to: ME.toLowerCase(),
    value: 25_000_000_000_000_000_000n,
    tokenAddress: TOKEN,
    tokenSymbol: 'USDT',
    tokenDecimals: 18,
    nonce: 4,
    blockNumber: 50,
    timestampMs: 1_752_600_600_000,
    direction: 'in',
    status: 'confirmed',
    ...over,
  };
}

describe('toActivity', () => {
  it('🔒 a remote failure NEVER blanks the ledger — remote:[] returns every local row', () => {
    const pending = [local({ hash: '0xa' }), local({ hash: '0xb' })];
    const items = toActivity(pending, [], [], ME);
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.source === 'local')).toBe(true);
  });

  it('shows an incoming transfer the wallet never sent — the whole point of 1.5.7', () => {
    const [item] = toActivity([], [remote()], [], ME);
    expect(item?.direction).toBe('in');
    expect(item?.label).toBe('0.005 tBNB');
    expect(item?.counterparty).toBe(OTHER.toLowerCase());
    expect(item?.source).toBe('remote');
  });

  it('shows an incoming BEP-20 transfer, formatted at the TOKEN decimals — the point of 1.5.8', () => {
    const [item] = toActivity([], [], [token()], ME);
    expect(item?.direction).toBe('in');
    expect(item?.label).toBe('25.0 USDT');
    expect(item?.counterparty).toBe(OTHER.toLowerCase());
    expect(item?.source).toBe('remote');
  });

  it('🔒 formats a non-18-decimal token at ITS OWN decimals, not NATIVE_DECIMALS', () => {
    // A 6-decimal token: 1500000 base units = 1.5 tokens. At 18 decimals it would misread as ~1e-12.
    const usdc = token({ hash: '0xusdc', tokenSymbol: 'USDC', tokenDecimals: 6, value: 1_500_000n });
    const [item] = toActivity([], [], [usdc], ME);
    expect(item?.label).toBe('1.5 USDC');
  });

  it('🔒 a token send WE made keeps the local label — the remote token row is skipped, not doubled', () => {
    const pending = [local({ hash: '0xtoken', valueWei: '0', label: '25 USDT' })];
    const indexedToken = [
      token({ hash: '0xtoken', from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' }),
    ];
    const items = toActivity(pending, [], indexedToken, ME);
    expect(items).toHaveLength(1);
    expect(items[0]?.label).toBe('25 USDT');
    expect(items[0]?.source).toBe('local');
  });

  it('gives two DIFFERENT tokens in one tx distinct rows — a hash-only key would collapse them', () => {
    const usdt = token({ hash: '0xswap', tokenAddress: TOKEN, tokenSymbol: 'USDT', value: 10n * 10n ** 18n });
    const busd = token({
      hash: '0xswap',
      tokenAddress: '0xe9e7cea3dedca5984780bafc599bd69add087d56',
      tokenSymbol: 'BUSD',
      value: 20n * 10n ** 18n,
    });
    const items = toActivity([], [], [usdt, busd], ME);
    expect(items).toHaveLength(2);
    // 🔒 Distinct render keys — the reason ActivityItem carries `id` and not just `hash`.
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });

  it('🔒 drops a zero-value token transfer — it conveys nothing and is a spam shape', () => {
    expect(toActivity([], [], [token({ value: 0n })], ME)).toHaveLength(0);
  });

  it('dedupes: a tx we sent AND the explorer indexed is ONE row, not two', () => {
    const pending = [local({ hash: '0xdup' })];
    const indexed = [remote({ hash: '0xdup', from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' })];
    const items = toActivity(pending, indexed, [], ME);
    expect(items).toHaveLength(1);
  });

  it('dedupes case-insensitively — explorers lowercase hashes, we may not', () => {
    const pending = [local({ hash: '0xABCDEF' })];
    const indexed = [remote({ hash: '0xabcdef', direction: 'out', from: ME.toLowerCase() })];
    expect(toActivity(pending, indexed, [], ME)).toHaveLength(1);
  });

  it('🔒 THE LOCAL LABEL WINS: a BEP-20 send is native-value 0, so remote would say "0 tBNB"', () => {
    const pending = [local({ hash: '0xtoken', valueWei: '0', label: '25 USDT' })];
    const indexed = [
      remote({ hash: '0xtoken', valueWei: 0n, from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' }),
    ];
    const [item] = toActivity(pending, indexed, [], ME);
    expect(item?.label, 'a token send was relabelled with its native value').toBe('25 USDT');
  });

  it('keeps remote block time and status on a merged row — they are the real ones', () => {
    const pending = [local({ hash: '0xdup', status: 'pending', submittedAt: 1_000 })];
    const indexed = [
      remote({ hash: '0xdup', status: 'confirmed', timestampMs: 9_999, from: ME.toLowerCase(), direction: 'out' }),
    ];
    const [item] = toActivity(pending, indexed, [], ME);
    expect(item?.status).toBe('confirmed');
    expect(item?.at).toBe(9_999);
  });

  it('keeps a just-broadcast tx visible — the mempool is not in any explorer index', () => {
    const items = toActivity([local({ hash: '0xfresh' })], [remote()], [], ME);
    expect(items.map((i) => i.hash)).toContain('0xfresh');
    expect(items.find((i) => i.hash === '0xfresh')?.status).toBe('pending');
  });

  it('drops third-party zero-value contract calls — an approval is not a transfer', () => {
    const noise = remote({ hash: '0xnoise', valueWei: 0n, direction: 'in' });
    expect(toActivity([], [noise], [], ME)).toHaveLength(0);
  });

  it('derives direction for a local row without a stored direction field', () => {
    const [out] = toActivity([local({ from: ME, to: OTHER })], [], [], ME);
    expect(out?.direction).toBe('out');
    const [self] = toActivity([local({ hash: '0xself', from: ME, to: ME })], [], [], ME);
    expect(self?.direction).toBe('self');
  });

  it('sorts newest first across all three sources', () => {
    const items = toActivity(
      [local({ hash: '0xold', submittedAt: 1_000 })],
      [remote({ hash: '0xmid', timestampMs: 2_000 })],
      [token({ hash: '0xnew', timestampMs: 3_000 })],
      ME,
    );
    expect(items.map((i) => i.hash)).toEqual(['0xnew', '0xmid', '0xold']);
  });

  it('🔒 sorts stably on equal timestamps — same-block txs must not swap between renders', () => {
    const a = remote({ hash: '0xaaa', timestampMs: 5_000 });
    const b = remote({ hash: '0xbbb', timestampMs: 5_000 });
    const first = toActivity([], [a, b], [], ME).map((i) => i.hash);
    const second = toActivity([], [b, a], [], ME).map((i) => i.hash);
    expect(first).toEqual(second);
  });

  // Gas fee on our own sends (1.5.9).
  it('shows the gas fee paid on an outgoing send: gasUsed × gasPrice, in the native coin', () => {
    const [item] = toActivity(
      [local({ status: 'confirmed', gasUsedWei: '21000', gasPriceWei: '1000000000' })],
      [],
      [],
      ME,
    );
    expect(item?.direction).toBe('out');
    expect(item?.fee).toBe('0.000021 tBNB'); // 21000 × 1 gwei
  });

  it('🔒 a TOKEN send pays gas in the NATIVE coin — the fee is tBNB even though the label is USDT', () => {
    const [item] = toActivity(
      [local({ valueWei: '0', label: '25 USDT', gasUsedWei: '50000', gasPriceWei: '3000000000' })],
      [],
      [],
      ME,
    );
    expect(item?.label).toBe('25 USDT');
    expect(item?.fee).toBe('0.00015 tBNB'); // 50000 × 3 gwei, native
  });

  it('has no fee before the tx is mined (gasUsed unknown) or on old rows without gas data', () => {
    const [pendingRow] = toActivity([local({ gasPriceWei: '1000000000' })], [], [], ME);
    expect(pendingRow?.fee).toBeUndefined(); // no gasUsedWei yet
    const [oldRow] = toActivity([local({ status: 'confirmed' })], [], [], ME);
    expect(oldRow?.fee).toBeUndefined(); // neither field present
  });

  it('never attaches a fee to a received row — we did not pay its gas', () => {
    const [item] = toActivity([], [remote()], [], ME);
    expect(item?.direction).toBe('in');
    expect(item?.fee).toBeUndefined();
  });

  it('keeps our fee on a merged row (explorer-indexed AND locally sent)', () => {
    const pending = [
      local({ hash: '0xdup', gasUsedWei: '21000', gasPriceWei: '1000000000' }),
    ];
    const indexed = [remote({ hash: '0xdup', from: ME.toLowerCase(), to: OTHER.toLowerCase(), direction: 'out' })];
    const [item] = toActivity(pending, indexed, [], ME);
    expect(item?.source).toBe('local');
    expect(item?.fee).toBe('0.000021 tBNB');
  });

  // Multi-chain aggregation (1.5.10): each row's native symbol comes from ITS OWN chain.
  it('labels each chain’s native transfer with that chain’s symbol — not one global one', () => {
    const eth = remote({ hash: '0xeth', chainId: 1, valueWei: 2_000_000_000_000_000_000n });
    const pol = remote({ hash: '0xpol', chainId: 137, valueWei: 3_000_000_000_000_000_000n, timestampMs: 1 });
    const items = toActivity([], [eth, pol], [], ME);
    const byHash = new Map(items.map((i) => [i.hash, i]));
    expect(byHash.get('0xeth')?.label).toBe('2.0 ETH');
    expect(byHash.get('0xpol')?.label).toBe('3.0 POL');
    // Each row carries its own chainId so the UI can resolve the right explorer + badge.
    expect(byHash.get('0xeth')?.chainId).toBe(1);
    expect(byHash.get('0xpol')?.chainId).toBe(137);
  });
});
