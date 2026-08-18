/**
 * Multicall3 batching (phases.md 1.11.3).
 *
 * 🔒 The contract these tests defend is "one bad token is dropped, the dashboard still renders".
 * Batching is where that is easiest to lose, because a naive handler turns one hostile contract
 * into an empty screen — which a user reads as "my funds are gone".
 */
import { describe, expect, it } from 'vitest';
import { AbiCoder, Interface } from 'ethers';
import { MULTICALL3_ADDRESS, MULTICALL_CHUNK, hasMulticall3, multicall } from './multicall';
import type { CallRequest, RpcProvider } from '../rpc/provider';

const coder = AbiCoder.defaultAbiCoder();
const MC = new Interface([
  'function aggregate3((address target,bool allowFailure,bytes callData)[] calls) view returns ((bool success,bytes returnData)[] returnData)',
]);

/** Encodes an aggregate3 response from scripted (success, returnData) pairs. */
function respond(pairs: readonly (readonly [boolean, string])[]): string {
  return MC.encodeFunctionResult('aggregate3', [pairs.map(([success, returnData]) => ({ success, returnData }))]);
}

function stub(handler: (req: CallRequest) => string): RpcProvider & { calls: CallRequest[] } {
  const calls: CallRequest[] = [];
  return {
    calls,
    chainId: 56,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    getCode: async () => '0xdeadbeef',
    call: async (r: CallRequest) => {
      calls.push(r);
      return handler(r);
    },
    estimateGas: async () => 0n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
}

const T = (n: number): string => `0x${String(n).padStart(40, '0')}`;
const uint = (v: bigint): string => coder.encode(['uint256'], [v]);

describe('hasMulticall3', () => {
  it('is true for every chain the wallet knows — all four were verified deployed', () => {
    expect(hasMulticall3(56)).toBe(true);
    expect(hasMulticall3(97)).toBe(true);
    expect(hasMulticall3(1)).toBe(true);
    expect(hasMulticall3(137)).toBe(true);
  });
});

describe('multicall', () => {
  it('sends ONE eth_call for many reads, addressed to Multicall3', async () => {
    const rpc = stub(() => respond([[true, uint(1n)], [true, uint(2n)], [true, uint(3n)]]));
    const out = await multicall(rpc, [
      { target: T(1), callData: '0xaa' },
      { target: T(2), callData: '0xbb' },
      { target: T(3), callData: '0xcc' },
    ]);
    expect(rpc.calls).toHaveLength(1);
    expect(rpc.calls[0]?.to).toBe(MULTICALL3_ADDRESS);
    expect(out.map((r) => r.data)).toEqual([uint(1n), uint(2n), uint(3n)]);
  });

  it('preserves input order, so results can be zipped back to their tokens by index', async () => {
    const rpc = stub(() => respond([[true, uint(7n)], [false, '0x'], [true, uint(9n)]]));
    const out = await multicall(rpc, [
      { target: T(1), callData: '0xaa' },
      { target: T(2), callData: '0xbb' },
      { target: T(3), callData: '0xcc' },
    ]);
    expect(out).toHaveLength(3);
    expect(out[0]?.data).toBe(uint(7n));
    expect(out[1]?.data).toBeNull();
    expect(out[2]?.data).toBe(uint(9n));
  });

  it('🔒 a reverting contract yields success:false and is isolated, not fatal', async () => {
    const rpc = stub(() => respond([[false, '0x'], [true, uint(5n)]]));
    const out = await multicall(rpc, [
      { target: T(1), callData: '0xaa' },
      { target: T(2), callData: '0xbb' },
    ]);
    expect(out[0]).toEqual({ success: false, data: null });
    expect(out[1]?.data).toBe(uint(5n));
  });

  it('🔒 THE EOA TRAP: success:true with EMPTY returnData is still unusable', async () => {
    // Verified against live BSC, not assumed. Calling a method on a codeless address SUCCEEDS at
    // the EVM level and returns empty data. A handler gating on `success` alone would hand '0x' to
    // a decoder, which throws — and an unisolated throw takes the whole batch, blanking the
    // dashboard because of one address that was never a token.
    const rpc = stub(() => respond([[true, '0x'], [true, uint(4n)]]));
    const out = await multicall(rpc, [
      { target: T(1), callData: '0xaa' },
      { target: T(2), callData: '0xbb' },
    ]);
    expect(out[0]?.success, 'the EVM really does report success here').toBe(true);
    expect(out[0]?.data, 'but the bytes are unusable and must be nulled').toBeNull();
    expect(out[1]?.data).toBe(uint(4n));
  });

  it('sets allowFailure on every call — plain aggregate would revert the whole batch', async () => {
    let decoded: readonly { allowFailure: boolean }[] = [];
    const rpc = stub((r) => {
      decoded = MC.decodeFunctionData('aggregate3', r.data ?? '0x')[0] as readonly {
        allowFailure: boolean;
      }[];
      return respond([[true, uint(1n)], [true, uint(2n)]]);
    });
    await multicall(rpc, [
      { target: T(1), callData: '0xaa' },
      { target: T(2), callData: '0xbb' },
    ]);
    expect(decoded.every((c) => c.allowFailure)).toBe(true);
  });

  it('chunks a list larger than the batch size across several calls', async () => {
    const n = MULTICALL_CHUNK + 5;
    const rpc = stub((r) => {
      const batch = MC.decodeFunctionData('aggregate3', r.data ?? '0x')[0] as readonly unknown[];
      return respond(batch.map(() => [true, uint(1n)] as const));
    });
    const out = await multicall(
      rpc,
      Array.from({ length: n }, (_, i) => ({ target: T(i), callData: '0xaa' })),
    );
    expect(rpc.calls).toHaveLength(2); // 50 + 5
    expect(out).toHaveLength(n);
  });

  it('makes no request at all for an empty list', async () => {
    const rpc = stub(() => respond([]));
    expect(await multicall(rpc, [])).toEqual([]);
    expect(rpc.calls).toHaveLength(0);
  });

  it('propagates a whole-batch failure so the caller can fall back', async () => {
    const rpc = stub(() => {
      throw new Error('execution reverted');
    });
    await expect(multicall(rpc, [{ target: T(1), callData: '0xaa' }])).rejects.toThrow();
  });
});
