/**
 * RPC layer (phases.md 1.5.1 DONE): ordered failover, rotate on transport faults, and
 * 🔒 1.5.1.2 — no user-identifying data leaves the wallet.
 */
import { describe, expect, it } from 'vitest';
import { FailoverRpcProvider } from './failover';
import { RpcCallError, RpcRevertError, RpcUnavailableError } from './errors';
import { decodeRevertReason } from './transport';
import type { FetchLike } from './transport';

const URLS = ['https://a.example', 'https://b.example', 'https://c.example'] as const;
const ADDR = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

/** Records every request, and answers per-URL from a script. */
function stubFetch(script: Record<string, () => Promise<Response> | Response>): {
  fetchImpl: FetchLike;
  calls: { url: string; init: RequestInit }[];
} {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const handler = script[url];
    if (!handler) {
      throw new Error('network unreachable');
    }
    return handler();
  };
  return { fetchImpl, calls };
}

function ok(result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
}

function rpcError(code: number, message: string, data?: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code, message, data } }), {
    status: 200,
  });
}

function down(): never {
  throw new Error('ECONNREFUSED');
}

describe('FailoverRpcProvider', () => {
  it('uses the first endpoint when it is healthy', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: () => ok('0x2a') });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    expect(await rpc.getBalance(ADDR)).toBe(42n);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(URLS[0]);
  });

  it('rotates past a dead endpoint to the next one', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: down, [URLS[1]]: () => ok('0x2a') });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    expect(await rpc.getBalance(ADDR)).toBe(42n);
    expect(calls.map((c) => c.url)).toEqual([URLS[0], URLS[1]]);
  });

  it('rotates past an HTTP error (non-2xx is a transport fault)', async () => {
    const { fetchImpl } = stubFetch({
      [URLS[0]]: () => new Response('bad gateway', { status: 502 }),
      [URLS[1]]: () => ok('0x1'),
    });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    expect(await rpc.getBalance(ADDR)).toBe(1n);
  });

  it('remembers the healthy endpoint — a dead primary costs ONE timeout, not one per call', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: down, [URLS[1]]: () => ok('0x1') });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await rpc.getBalance(ADDR);
    await rpc.getBalance(ADDR);
    await rpc.getBalance(ADDR);
    expect(rpc.activeIndex).toBe(1);
    // URLS[0] was tried exactly once — the first time. Then we stuck with the one that works.
    expect(calls.filter((c) => c.url === URLS[0])).toHaveLength(1);
    expect(calls.filter((c) => c.url === URLS[1])).toHaveLength(3);
  });

  it('throws a typed error when EVERY endpoint is down', async () => {
    const { fetchImpl, calls } = stubFetch({});
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await expect(rpc.getBalance(ADDR)).rejects.toThrow(RpcUnavailableError);
    expect(calls).toHaveLength(3); // all three were tried
  });

  it('rejects an empty endpoint list at construction', () => {
    expect(() => new FailoverRpcProvider(97, [])).toThrow(RpcUnavailableError);
  });

  it('🔒 does NOT rotate on a revert — a revert is an ANSWER, not an outage', async () => {
    // Rotating here would spam every endpoint AND risk masking the revert reason the user must
    // see before signing (phases.md 1.5.5.1).
    const { fetchImpl, calls } = stubFetch({
      [URLS[0]]: () => rpcError(3, 'execution reverted', encodeErrorString('insufficient balance')),
      [URLS[1]]: () => ok('0x1'),
    });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await expect(rpc.estimateGas({ to: ADDR })).rejects.toThrow(RpcRevertError);
    expect(calls).toHaveLength(1); // ONLY the first endpoint was asked
  });

  it('🔒 does NOT rotate on a JSON-RPC error — the node answered', async () => {
    const { fetchImpl, calls } = stubFetch({
      [URLS[0]]: () => rpcError(-32000, 'insufficient funds for gas'),
      [URLS[1]]: () => ok('0x1'),
    });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await expect(rpc.estimateGas({ to: ADDR })).rejects.toThrow(RpcCallError);
    expect(calls).toHaveLength(1);
  });

  it('surfaces the decoded revert reason (this is what the user actually reads)', async () => {
    const { fetchImpl } = stubFetch({
      [URLS[0]]: () => rpcError(3, 'execution reverted', encodeErrorString('ERC20: transfer amount exceeds balance')),
    });
    const rpc = new FailoverRpcProvider(97, [URLS[0]], { fetchImpl });
    await expect(rpc.estimateGas({ to: ADDR })).rejects.toThrow(
      /ERC20: transfer amount exceeds balance/,
    );
  });
});

describe('🔒 1.5.1.2 — no user-identifying data leaves the wallet', () => {
  it('sends EXACTLY one header: content-type. Nothing else.', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: () => ok('0x0') });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await rpc.getBalance(ADDR);

    const init = calls[0]?.init;
    const headers = init?.headers as Record<string, string>;
    // A public RPC endpoint is an untrusted observer. It already learns our IP and which
    // addresses we ask about — it must learn NOTHING more. No API key, no client id, no
    // wallet version, no telemetry. If this test fails, something started leaking.
    expect(Object.keys(headers).sort()).toEqual(['content-type']);
    expect(headers['content-type']).toBe('application/json');
  });

  it('🔒 never sends cookies', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: () => ok('0x0') });
    await new FailoverRpcProvider(97, URLS, { fetchImpl }).getBalance(ADDR);
    expect(calls[0]?.init.credentials).toBe('omit');
  });

  it('sends a bare JSON-RPC 2.0 body — no extra fields', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: () => ok('0x0') });
    await new FailoverRpcProvider(97, URLS, { fetchImpl }).getBalance(ADDR);
    const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['id', 'jsonrpc', 'method', 'params']);
    expect(body['jsonrpc']).toBe('2.0');
    expect(body['method']).toBe('eth_getBalance');
  });
});

describe('rpc encoding', () => {
  it('encodes bigint values as minimal hex QUANTITY (no leading zeros)', async () => {
    const { fetchImpl, calls } = stubFetch({ [URLS[0]]: () => ok('0x5208') });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    await rpc.estimateGas({ to: ADDR, value: 1_000_000_000_000_000_000n });
    const body = JSON.parse(String(calls[0]?.init.body)) as { params: [Record<string, string>] };
    expect(body.params[0]['value']).toBe('0xde0b6b3a7640000'); // 1e18, no leading zero
  });

  it('reads a receipt, mapping status/gasUsed to bigint-safe values', async () => {
    const { fetchImpl } = stubFetch({
      [URLS[0]]: () =>
        ok({ status: '0x1', blockNumber: '0x2a', gasUsed: '0x5208', transactionHash: '0xabc' }),
    });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    const receipt = await rpc.getTransactionReceipt('0xabc');
    expect(receipt).toEqual({ hash: '0xabc', status: 1, blockNumber: 42, gasUsed: 21_000n });
  });

  it('returns null for a receipt that is still pending', async () => {
    const { fetchImpl } = stubFetch({ [URLS[0]]: () => ok(null) });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    expect(await rpc.getTransactionReceipt('0xabc')).toBeNull();
  });

  it('reports a reverted-on-chain receipt as status 0', async () => {
    const { fetchImpl } = stubFetch({
      [URLS[0]]: () => ok({ status: '0x0', blockNumber: '0x1', gasUsed: '0x1' }),
    });
    const rpc = new FailoverRpcProvider(97, URLS, { fetchImpl });
    expect((await rpc.getTransactionReceipt('0xabc'))?.status).toBe(0);
  });
});

describe('decodeRevertReason', () => {
  it('decodes a standard Error(string) revert', () => {
    expect(decodeRevertReason(encodeErrorString('nope'))).toBe('nope');
    expect(decodeRevertReason(encodeErrorString('ERC20: insufficient allowance'))).toBe(
      'ERC20: insufficient allowance',
    );
  });

  it('returns null for a custom error / empty revert (caller keeps the raw data)', () => {
    expect(decodeRevertReason('0xdeadbeef')).toBeNull();
    expect(decodeRevertReason('0x')).toBeNull();
    expect(decodeRevertReason(undefined)).toBeNull();
  });
});

/** Builds a canonical `Error(string)` revert payload: selector | offset | length | utf8. */
function encodeErrorString(reason: string): string {
  const bytes = new TextEncoder().encode(reason);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const padded = hex.padEnd(Math.ceil(bytes.length / 32) * 64, '0');
  return (
    '0x08c379a0' +
    (32).toString(16).padStart(64, '0') +
    bytes.length.toString(16).padStart(64, '0') +
    padded
  );
}
