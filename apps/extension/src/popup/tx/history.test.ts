/**
 * The remote-history gate (phases.md 1.5.7.1).
 * 🔒 The whole reason this module exists: "feature off ⇒ zero network" must be provable at ONE
 * seam. If `providerFactory` is never called, no provider exists, so no request can exist.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  HistoryError,
  type ChainId,
  type HistoryProvider,
  type HistoryTx,
  type TokenTransferTx,
} from '@qnovaa/core';
import { fetchRemoteHistory, isTerminal } from './history';

const ME = '0x1111111111111111111111111111111111111111';

const TX: HistoryTx = {
  hash: '0xaaaa',
  chainId: 97,
  from: '0x2222222222222222222222222222222222222222',
  to: ME,
  valueWei: 5_000_000_000_000_000n,
  nonce: 1,
  blockNumber: 42,
  timestampMs: 1_752_600_000_000,
  direction: 'in',
  status: 'confirmed',
};

const TOKEN_TX: TokenTransferTx = {
  hash: '0xbbbb',
  chainId: 97,
  from: '0x2222222222222222222222222222222222222222',
  to: ME,
  value: 25_000_000_000_000_000_000n,
  tokenAddress: '0x55d398326f99059ff775485246999027b3197955',
  tokenSymbol: 'USDT',
  tokenDecimals: 18,
  nonce: 2,
  blockNumber: 43,
  timestampMs: 1_752_600_100_000,
  direction: 'in',
  status: 'confirmed',
};

/**
 * A provider stub. `native`/`tokens` may each be a result array or an Error to reject with — so a
 * test can fail one call and prove the pair still behaves (either failing fails the whole fetch).
 */
function factoryReturning(
  native: readonly HistoryTx[] | Error,
  tokens: readonly TokenTransferTx[] | Error = [],
) {
  return vi.fn((chainId: ChainId, _apiKey: string): HistoryProvider => ({
    chainId,
    listNativeTransfers: () => (native instanceof Error ? Promise.reject(native) : Promise.resolve(native)),
    listTokenTransfers: () => (tokens instanceof Error ? Promise.reject(tokens) : Promise.resolve(tokens)),
  }));
}

describe('fetchRemoteHistory', () => {
  it('🔒 DISABLED ⇒ the provider factory is never called — there is nothing to send a request', async () => {
    const factory = factoryReturning([TX]);
    const result = await fetchRemoteHistory({ enabled: false, apiKey: 'KEY' }, factory, 97, ME);

    expect(factory, 'a provider was built while the feature was off').not.toHaveBeenCalled();
    expect(result).toEqual({ txs: [], tokens: [], error: null });
  });

  it('🔒 off is not a failure — it raises no error for the UI to nag about', async () => {
    const result = await fetchRemoteHistory({ enabled: false, apiKey: '' }, factoryReturning([]), 97, ME);
    expect(result.error).toBeNull();
  });

  it('enabled with NO key ⇒ builds a keyless (proxy) provider — receives now just work (1.5.10)', async () => {
    const factory = factoryReturning([TX], [TOKEN_TX]);
    const result = await fetchRemoteHistory({ enabled: true, apiKey: '' }, factory, 97, ME);

    // The factory is called with an empty key; config/history routes that to the proxy.
    expect(factory).toHaveBeenCalledWith(97, '');
    expect(result).toEqual({ txs: [TX], tokens: [TOKEN_TX], error: null });
  });

  it('enabled WITH the user’s own key ⇒ the key is passed through (direct-to-Etherscan override)', async () => {
    const factory = factoryReturning([TX], [TOKEN_TX]);
    const result = await fetchRemoteHistory({ enabled: true, apiKey: 'KEY' }, factory, 97, ME);

    expect(factory).toHaveBeenCalledWith(97, 'KEY');
    expect(result).toEqual({ txs: [TX], tokens: [TOKEN_TX], error: null });
  });

  it('🔒 either call failing fails the pair — both arrays empty, so downstream shows local only', async () => {
    // Native succeeds, tokens rejects: the fetch as a whole degrades to an error with empty data,
    // never a half-populated result that a later refactor could misread as "token history is empty".
    const factory = factoryReturning([TX], new HistoryError('rate-limited', 'slow down'));
    const result = await fetchRemoteHistory({ enabled: true, apiKey: 'KEY' }, factory, 97, ME);
    expect(result).toEqual({ txs: [], tokens: [], error: 'rate-limited' });
  });

  it('🔒 NEVER throws — every failure becomes a code, so the caller cannot forget to catch', async () => {
    const cases: [unknown, string][] = [
      [new HistoryError('bad-key', 'rejected'), 'bad-key'],
      [new HistoryError('rate-limited', 'slow down'), 'rate-limited'],
      [new HistoryError('unavailable', 'down'), 'unavailable'],
      // An unexpected throw must NOT escape and must NOT be trusted as a code.
      [new Error('boom https://api.etherscan.io/v2/api?apikey=SECRET'), 'unavailable'],
    ];
    for (const [thrown, code] of cases) {
      const factory = factoryReturning(thrown as Error);
      const result = await fetchRemoteHistory({ enabled: true, apiKey: 'KEY' }, factory, 97, ME);
      expect(result.txs).toEqual([]);
      expect(result.error).toBe(code);
    }
  });

  it('🔒 a non-HistoryError is not stringified into the result — it could carry the key', async () => {
    const factory = factoryReturning(new Error('boom apikey=SECRETKEY123'));
    const result = await fetchRemoteHistory({ enabled: true, apiKey: 'SECRETKEY123' }, factory, 97, ME);
    expect(JSON.stringify(result)).not.toContain('SECRETKEY123');
  });

  it('stops asking after any failure — a bad key will not fix itself inside one popup session', () => {
    expect(isTerminal(null)).toBe(false);
    expect(isTerminal('bad-key')).toBe(true);
    expect(isTerminal('rate-limited')).toBe(true);
    expect(isTerminal('unavailable')).toBe(true);
  });
});
