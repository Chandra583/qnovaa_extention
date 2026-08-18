/**
 * Transaction pipeline (phases.md 1.5.3 + 1.5.5).
 * 🔒 Covers the security-critical branches with NO chain: build→sign→serialize recovers to the
 * signer; unlimited-approval is flagged; a revert blocks the send with its reason; the chain
 * allowlist rejects ETH/Polygon.
 */
import { describe, expect, it } from 'vitest';
import { MaxUint256, Transaction, getAddress, parseEther } from 'ethers';
import { nativeTransferIntent, tokenTransferIntent, parseAmount, ERC20 } from './build';
import { decodeAction, isUnlimitedApproval, formatAmount } from './decode';
import { Level1Simulator } from './simulate';
import { signIntent } from './sign';
import { isSignCapable } from '../chains/registry';
import { EcdsaSigner } from '../signers/ecdsa';
import { RpcRevertError } from '../rpc/errors';
import type { RpcProvider, CallRequest } from '../rpc/provider';
import type { TxIntent } from './types';

// Hardhat account 0 — well-known test key (rules.md: never a real fresh key).
const PK = new Uint8Array([
  0xac, 0x09, 0x74, 0xbe, 0xc3, 0x9a, 0x17, 0xe3, 0x6b, 0xa4, 0xa6, 0xb4, 0xd2, 0x38, 0xff, 0x94,
  0x4b, 0xac, 0xb4, 0x78, 0xcb, 0xed, 0x5e, 0xfc, 0xae, 0x78, 0x4d, 0x7b, 0xf4, 0xf2, 0xff, 0x80,
]);
const ADDR0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const USDT = '0x55d398326f99059fF775485246999027B3197955';

const gas = { nonce: 3, gasLimit: 21_000n, gasPrice: 3_000_000_000n };

describe('🔒 chain allowlist (isSignCapable) — the worker gate', () => {
  it('permits BSC mainnet (56) and testnet (97)', () => {
    expect(isSignCapable(56)).toBe(true);
    expect(isSignCapable(97)).toBe(true);
  });
  it('REFUSES Ethereum (1) and Polygon (137) — read-only, signing forbidden', () => {
    expect(isSignCapable(1)).toBe(false);
    expect(isSignCapable(137)).toBe(false);
  });
  it('refuses any unknown chain', () => {
    expect(isSignCapable(999)).toBe(false);
  });
});

describe('build → sign → serialize', () => {
  it('signs a native BNB transfer that recovers to the sender', async () => {
    const intent = nativeTransferIntent(97, TO, parseEther('1'), gas.nonce, gas.gasLimit, gas.gasPrice);
    const signer = new EcdsaSigner(PK);
    const { rawTx, hash } = await signIntent(signer, 0, intent);

    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
    const parsed = Transaction.from(rawTx);
    expect(parsed.from).toBe(ADDR0); // 🔒 recovers to the right signer
    expect(parsed.to).toBe(TO);
    expect(parsed.value).toBe(parseEther('1'));
    expect(parsed.chainId).toBe(97n);
  });

  it('builds a token transfer whose calldata decodes back to transfer(to, amount)', async () => {
    const amount = parseAmount('25', 18);
    const intent = tokenTransferIntent(97, USDT, TO, amount, gas.nonce, gas.gasLimit, gas.gasPrice);
    expect(intent.to).toBe(getAddress(USDT)); // tx goes TO the token contract
    expect(intent.value).toBe(0n);
    const action = decodeAction(intent.to, intent.value, intent.data);
    expect(action).toMatchObject({ kind: 'transfer', to: TO, amount });
  });

  it('🔒 amount parsing is bigint-exact — no float', () => {
    expect(parseAmount('0.1', 18)).toBe(100_000_000_000_000_000n);
    expect(parseAmount('1', 6)).toBe(1_000_000n);
    expect(formatAmount(1_000_000n, 6)).toBe('1.0');
  });
});

describe('calldata decode + 🔒 unlimited-approval detection', () => {
  it('decodes a native transfer', () => {
    expect(decodeAction(TO, parseEther('2'), '0x')).toEqual({
      kind: 'native',
      to: TO,
      valueWei: parseEther('2'),
    });
  });

  it('🔒 flags approve(spender, MaxUint256) as unlimited', () => {
    const data = ERC20.encodeFunctionData('approve', [TO, MaxUint256]);
    const action = decodeAction(USDT, 0n, data);
    expect(action).toMatchObject({ kind: 'approve', spender: TO, unlimited: true });
  });

  it('🔒 flags near-max approvals as unlimited (dApps use sentinels below the ceiling)', () => {
    expect(isUnlimitedApproval(MaxUint256)).toBe(true);
    expect(isUnlimitedApproval(MaxUint256 - 5n)).toBe(true);
  });

  it('does NOT flag an exact-amount approval', () => {
    const data = ERC20.encodeFunctionData('approve', [TO, parseAmount('100', 18)]);
    const action = decodeAction(USDT, 0n, data);
    expect(action).toMatchObject({ kind: 'approve', unlimited: false });
    expect(isUnlimitedApproval(parseAmount('100', 18))).toBe(false);
  });

  it('returns `unknown` for unrecognised calldata rather than guessing', () => {
    const action = decodeAction(USDT, 0n, '0xdeadbeef');
    expect(action.kind).toBe('unknown');
  });
});

/** A stub RPC that returns/throws exactly what each test scripts. */
function stubRpc(overrides: Partial<RpcProvider>): RpcProvider {
  const base: RpcProvider = {
    chainId: 97,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    call: async () => '0x',
    getCode: async () => '0xdeadbeef',
    estimateGas: async () => 21_000n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
  return { ...base, ...overrides };
}

const INTENT: TxIntent = {
  chainId: 97,
  to: TO,
  value: parseEther('1'),
  data: '0x',
  nonce: 0,
  gasLimit: 21_000n,
  gasPrice: 1n,
};

describe('Level 1 simulation', () => {
  it('passes a good tx and returns the gas estimate', async () => {
    const sim = new Level1Simulator(stubRpc({ estimateGas: async () => 21_000n }));
    const res = await sim.simulate(INTENT);
    expect(res).toEqual({ ok: true, revertReason: null, gasEstimate: 21_000n });
  });

  it('🔒 BLOCKS a reverting tx and surfaces the decoded reason', async () => {
    const sim = new Level1Simulator(
      stubRpc({
        call: async (_r: CallRequest) => {
          throw new RpcRevertError('ERC20: transfer amount exceeds balance', '0x');
        },
      }),
    );
    const res = await sim.simulate(INTENT);
    expect(res.ok).toBe(false);
    expect(res.revertReason).toBe('ERC20: transfer amount exceeds balance');
  });

  it('catches a revert that only surfaces at estimateGas', async () => {
    const sim = new Level1Simulator(
      stubRpc({
        call: async () => '0x',
        estimateGas: async () => {
          throw new RpcRevertError('out of gas region', '0x');
        },
      }),
    );
    const res = await sim.simulate(INTENT);
    expect(res.ok).toBe(false);
    expect(res.revertReason).toBe('out of gas region');
  });

  it('re-throws a transport failure (a network error is not a verdict)', async () => {
    const sim = new Level1Simulator(
      stubRpc({
        call: async () => {
          throw new Error('ECONNREFUSED');
        },
      }),
    );
    await expect(sim.simulate(INTENT)).rejects.toThrow('ECONNREFUSED');
  });
});
