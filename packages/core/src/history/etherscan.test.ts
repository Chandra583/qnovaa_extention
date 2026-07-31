import { describe, expect, it, vi } from 'vitest';
import { EtherscanHistoryProvider, deriveDirection, parseTokenTxList, parseTxList } from './etherscan';
import { HistoryError } from './errors';
import type { FetchLike } from '../rpc/transport';

const ME = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x55d398326f99059fF775485246999027B3197955';
const KEY = 'ABCDEF1234567890ABCDEF1234567890AB';

function row(over: Record<string, string> = {}): Record<string, string> {
  return {
    hash: '0xaaaa',
    from: OTHER,
    to: ME,
    value: '5000000000000000',
    nonce: '7',
    blockNumber: '42',
    timeStamp: '1752600000',
    isError: '0',
    ...over,
  };
}

/** One `tokentx` row — same envelope, but token-specific fields the sender's contract controls. */
function tokenRow(over: Record<string, string> = {}): Record<string, string> {
  return {
    hash: '0xbbbb',
    from: OTHER,
    to: ME,
    contractAddress: TOKEN,
    value: '25000000000000000000',
    tokenName: 'Tether USD',
    tokenSymbol: 'USDT',
    tokenDecimal: '18',
    nonce: '9',
    blockNumber: '50',
    timeStamp: '1752600100',
    ...over,
  };
}

function ok(result: unknown): unknown {
  return { status: '1', message: 'OK', result };
}

/** A fetch stub that records what it was called with and replies with `body`. */
function stubFetch(body: unknown, init?: { status?: number; throws?: boolean }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl: FetchLike = (url, reqInit) => {
    calls.push({ url, init: reqInit });
    if (init?.throws === true) {
      return Promise.reject(new Error(`network down: ${url}`));
    }
    return Promise.resolve({
      ok: (init?.status ?? 200) < 400,
      status: init?.status ?? 200,
      json: () => Promise.resolve(body),
    } as Response);
  };
  return { impl, calls };
}

describe('deriveDirection', () => {
  it('reads in / out / self', () => {
    expect(deriveDirection(OTHER, ME, ME)).toBe('in');
    expect(deriveDirection(ME, OTHER, ME)).toBe('out');
    expect(deriveDirection(ME, ME, ME)).toBe('self');
  });

  it('is case-insensitive — a checksummed address is the same address', () => {
    const checksummed = '0x1111111111111111111111111111111111111111'.toUpperCase();
    expect(deriveDirection(OTHER, checksummed, ME)).toBe('in');
    expect(deriveDirection(checksummed, OTHER, ME)).toBe('out');
  });

  it('treats a contract creation (no recipient) as outgoing', () => {
    expect(deriveDirection(ME, '', ME)).toBe('out');
  });
});

describe('parseTxList', () => {
  it('normalises a row: bigint value, ms timestamp, lowercased addresses', () => {
    const [tx] = parseTxList(ok([row()]), ME, 97);
    expect(tx).toBeDefined();
    expect(tx?.valueWei).toBe(5_000_000_000_000_000n);
    expect(tx?.timestampMs).toBe(1_752_600_000_000);
    expect(tx?.from).toBe(OTHER.toLowerCase());
    expect(tx?.direction).toBe('in');
    expect(tx?.status).toBe('confirmed');
    expect(tx?.chainId).toBe(97);
  });

  it('reads failure from isError, not txreceipt_status (empty on pre-Byzantium rows)', () => {
    const [tx] = parseTxList(ok([row({ isError: '1', txreceipt_status: '' })]), ME, 97);
    expect(tx?.status).toBe('failed');
  });

  it('🔒 an empty history is SUCCESS, not an error — every fresh wallet hits this', () => {
    const empty = { status: '0', message: 'No transactions found', result: [] };
    expect(parseTxList(empty, ME, 97)).toEqual([]);
  });

  it('maps a rejected key to bad-key', () => {
    const bad = { status: '0', message: 'NOTOK', result: 'Invalid API Key' };
    expect(() => parseTxList(bad, ME, 97)).toThrow(
      expect.objectContaining({ code: 'bad-key' }) as Error,
    );
  });

  it('maps a rate limit to rate-limited', () => {
    const limited = { status: '0', message: 'NOTOK', result: 'Max calls per sec rate limit reached' };
    expect(() => parseTxList(limited, ME, 97)).toThrow(
      expect.objectContaining({ code: 'rate-limited' }) as Error,
    );
  });

  it('maps anything untrustworthy to malformed — never a raw throw', () => {
    for (const junk of [null, 'nope', 42, {}, { status: '1', result: 'not-an-array' }, ok([{}]), ok(['x'])]) {
      let thrown: unknown;
      try {
        parseTxList(junk, ME, 97);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, `input ${JSON.stringify(junk)} must throw`).toBeInstanceOf(HistoryError);
      expect((thrown as HistoryError).code).toBe('malformed');
    }
  });

  it('rejects a row whose value is not an integer rather than coercing it', () => {
    expect(() => parseTxList(ok([row({ value: '1.5' })]), ME, 97)).toThrow(
      expect.objectContaining({ code: 'malformed' }) as Error,
    );
  });
});

describe('parseTokenTxList', () => {
  it('normalises a token row: value at the token decimals, symbol, lowercased contract', () => {
    const [tx] = parseTokenTxList(ok([tokenRow()]), ME, 97);
    expect(tx).toBeDefined();
    expect(tx?.value).toBe(25_000_000_000_000_000_000n);
    expect(tx?.tokenSymbol).toBe('USDT');
    expect(tx?.tokenDecimals).toBe(18);
    expect(tx?.tokenAddress).toBe(TOKEN.toLowerCase());
    expect(tx?.direction).toBe('in');
    // 🔒 A tokentx row is always a mined, successful Transfer — there is no failed status here.
    expect(tx?.status).toBe('confirmed');
  });

  it('🔒 an empty token history is SUCCESS, not an error — a wallet with no tokens hits this', () => {
    const empty = { status: '0', message: 'No transactions found', result: [] };
    expect(parseTokenTxList(empty, ME, 97)).toEqual([]);
  });

  it('shares the envelope: a rejected key still throws bad-key on the token path', () => {
    const bad = { status: '0', message: 'NOTOK', result: 'Invalid API Key' };
    expect(() => parseTokenTxList(bad, ME, 97)).toThrow(
      expect.objectContaining({ code: 'bad-key' }) as Error,
    );
  });

  it('🔒 SKIPS a poisoned row rather than throwing — one bad airdrop must not hide real tokens', () => {
    const good = tokenRow();
    for (const poison of [
      tokenRow({ contractAddress: '' }), // not a token transfer
      tokenRow({ tokenDecimal: '999' }), // out-of-range decimals
      tokenRow({ tokenDecimal: 'abc' }), // non-numeric decimals
      tokenRow({ tokenSymbol: '' }), // no symbol
      tokenRow({ tokenSymbol: 'X'.repeat(64) }), // pathological symbol
      tokenRow({ value: '1.5' }), // non-integer value
    ]) {
      const rows = parseTokenTxList(ok([poison, good]), ME, 97);
      // The good row survives; the poisoned one is dropped, not thrown.
      expect(rows).toHaveLength(1);
      expect(rows[0]?.hash).toBe('0xbbbb');
    }
  });

  it('🔒 does not throw on a non-object row — it is skipped, keeping the list resilient', () => {
    expect(parseTokenTxList(ok(['x', 42, null, tokenRow()]), ME, 97)).toHaveLength(1);
  });
});

describe('EtherscanHistoryProvider', () => {
  it('🔒 sends an EMPTY header set, no cookies, no cache, and no body', async () => {
    const { impl, calls } = stubFetch(ok([row()]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl });
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });

    expect(calls).toHaveLength(1);
    const sent = calls[0]?.init;
    // The whole point: adding a header here leaks something. Assert the set exactly.
    expect(sent?.headers).toBeUndefined();
    expect(sent?.body).toBeUndefined();
    expect(sent?.method).toBe('GET');
    expect(sent?.credentials).toBe('omit');
    expect(sent?.cache).toBe('no-store');
  });

  it('🔒 the key appears in the URL and NOWHERE else — not in any error, on any path', async () => {
    const paths: { body: unknown; status?: number; throws?: boolean }[] = [
      { body: { status: '0', message: 'NOTOK', result: 'Invalid API Key' } },
      { body: { status: '0', message: 'NOTOK', result: 'Max calls per sec rate limit reached' } },
      { body: 'garbage' },
      { body: null, status: 500 },
      { body: null, status: 429 },
      // The nastiest one: fetch rejects with a message containing the full URL, key included.
      { body: null, throws: true },
    ];

    for (const path of paths) {
      const { impl } = stubFetch(path.body, { status: path.status, throws: path.throws });
      const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl });
      let thrown: unknown;
      try {
        await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(HistoryError);
      const dump = `${String(thrown)} ${JSON.stringify(thrown)} ${(thrown as Error).stack ?? ''}`;
      expect(dump, 'an error leaked the API key').not.toContain(KEY);
      expect(dump, 'an error leaked the address').not.toContain(ME);
    }
  });

  it('🔒 an unsupported chain throws at construction — zero requests exist to be sent', () => {
    const { impl, calls } = stubFetch(ok([]));
    // @ts-expect-error 1.5.7: 999 is not a ChainId — the runtime guard must hold anyway, because
    // the shell reads chain ids from storage, where a type annotation proves nothing.
    expect(() => new EtherscanHistoryProvider(999, { apiKey: KEY, fetchImpl: impl })).toThrow(
      expect.objectContaining({ code: 'unsupported-chain' }) as Error,
    );
    expect(calls).toHaveLength(0);
  });

  it('🔒 an empty key never reaches the network', async () => {
    const { impl, calls } = stubFetch(ok([]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: '', fetchImpl: impl });
    await expect(provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 })).rejects.toThrow(
      expect.objectContaining({ code: 'no-key' }) as Error,
    );
    expect(calls).toHaveLength(0);
  });

  it('builds the documented query — and serves chainid 97, our default', async () => {
    const { impl, calls } = stubFetch(ok([row()]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl });
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });

    const url = new URL(calls[0]?.url ?? '');
    expect(url.origin + url.pathname).toBe('https://api.etherscan.io/v2/api');
    expect(url.searchParams.get('chainid')).toBe('97');
    expect(url.searchParams.get('action')).toBe('txlist');
    expect(url.searchParams.get('address')).toBe(ME);
    expect(url.searchParams.get('offset')).toBe('25');
    expect(url.searchParams.get('sort')).toBe('desc');
  });

  it('listTokenTransfers hits the SAME endpoint with action=tokentx and nothing else changed', async () => {
    const { impl, calls } = stubFetch(ok([tokenRow()]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl });
    const [tx] = await provider.listTokenTransfers({ chainId: 97, address: ME, limit: 25 });

    const url = new URL(calls[0]?.url ?? '');
    expect(url.origin + url.pathname).toBe('https://api.etherscan.io/v2/api');
    expect(url.searchParams.get('action')).toBe('tokentx');
    expect(url.searchParams.get('chainid')).toBe('97');
    expect(url.searchParams.get('address')).toBe(ME);
    // 🔒 The header set stays empty on the token path too — same request builder, same contract.
    expect(calls[0]?.init.headers).toBeUndefined();
    expect(tx?.tokenSymbol).toBe('USDT');
  });

  it('🔒 an empty key never reaches the network on the token path either', async () => {
    const { impl, calls } = stubFetch(ok([]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: '', fetchImpl: impl });
    await expect(provider.listTokenTransfers({ chainId: 97, address: ME, limit: 25 })).rejects.toThrow(
      expect.objectContaining({ code: 'no-key' }) as Error,
    );
    expect(calls).toHaveLength(0);
  });

  it('keyless (proxy) mode: an empty key DOES fetch — via the proxy baseUrl, with NO apikey param (1.5.10)', async () => {
    const { impl, calls } = stubFetch(ok([row()]));
    const provider = new EtherscanHistoryProvider(97, {
      apiKey: '',
      keyless: true,
      baseUrl: 'https://qnovaa-history.example.workers.dev/',
      fetchImpl: impl,
    });
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? '');
    // Hits the PROXY, not Etherscan directly.
    expect(url.origin + url.pathname).toBe('https://qnovaa-history.example.workers.dev/');
    // 🔒 The client URL carries NO key — the proxy injects it server-side.
    expect(url.searchParams.has('apikey')).toBe(false);
    expect(url.searchParams.get('chainid')).toBe('97');
    expect(url.searchParams.get('action')).toBe('txlist');
    expect(url.searchParams.get('address')).toBe(ME);
  });

  it('🔒 keyless WITHOUT a proxy baseUrl is refused at construction, not at request time', () => {
    // `keyless` asserts "a proxy holds the key". With no proxy that is false, and believing it
    // would suppress the empty-key guard — a keyless request would hit Etherscan raw and come back
    // `bad-key`, telling the user to check a key they never entered. No object may exist that
    // could send it, same posture as the unsupported-chain check.
    const { impl, calls } = stubFetch(ok([]));
    expect(() => new EtherscanHistoryProvider(97, { apiKey: '', keyless: true, fetchImpl: impl })).toThrow(
      expect.objectContaining({ code: 'no-key' }) as Error,
    );
    expect(calls).toHaveLength(0);
  });

  it('🔒 a user key IS sent as apikey when present (direct-to-Etherscan override)', async () => {
    const { impl, calls } = stubFetch(ok([row()]));
    const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl });
    await provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });
    const url = new URL(calls[0]?.url ?? '');
    expect(url.searchParams.get('apikey')).toBe(KEY);
  });

  it('aborts a hung request rather than hanging the activity screen', async () => {
    vi.useFakeTimers();
    try {
      const impl: FetchLike = (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        });
      const provider = new EtherscanHistoryProvider(97, { apiKey: KEY, fetchImpl: impl, timeoutMs: 50 });
      const pending = provider.listNativeTransfers({ chainId: 97, address: ME, limit: 25 });
      const assertion = expect(pending).rejects.toThrow(
        expect.objectContaining({ code: 'unavailable' }) as Error,
      );
      await vi.advanceTimersByTimeAsync(60);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
