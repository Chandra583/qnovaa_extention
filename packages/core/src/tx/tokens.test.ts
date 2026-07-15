/**
 * BEP-20 token registry + on-chain metadata (phases.md 1.5.4).
 * 🔒 Curated list is per-chain (no testnet addresses invented); custom tokens read decimals FROM
 * CHAIN so a send is never mis-scaled.
 */
import { describe, expect, it } from 'vitest';
import { AbiCoder, getAddress } from 'ethers';
import { curatedTokens, fetchToken, tokenBalance } from './tokens';
import { ERC20, tokenTransferIntent, parseAmount } from './build';
import { decodeAction } from './decode';
import type { RpcProvider, CallRequest } from '../rpc/provider';

const OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TOKEN = '0x55d398326f99059fF775485246999027B3197955';
const coder = AbiCoder.defaultAbiCoder();

describe('curated token registry', () => {
  it('🔒 ships mainnet (56) tokens but NO testnet (97) addresses — none invented', () => {
    expect(curatedTokens(56).map((t) => t.symbol)).toContain('QNC');
    expect(curatedTokens(56).map((t) => t.symbol)).toEqual(['QNC', 'USDT', 'USDC', 'BUSD']);
    expect(curatedTokens(97)).toEqual([]);
  });

  it('all curated addresses are valid EIP-55 checksummed', () => {
    for (const t of curatedTokens(56)) {
      expect(getAddress(t.address)).toBe(t.address);
    }
  });
});

/** An RPC stub that answers ERC-20 view calls by selector. */
function tokenRpc(values: { decimals: number; symbol: string; name: string; balance?: bigint }): RpcProvider {
  const sel = (fn: string): string => ERC20.getFunction(fn)?.selector ?? '';
  const bySelector: Record<string, string> = {
    [sel('decimals')]: coder.encode(['uint8'], [values.decimals]),
    [sel('symbol')]: coder.encode(['string'], [values.symbol]),
    [sel('name')]: coder.encode(['string'], [values.name]),
    [sel('balanceOf')]: coder.encode(['uint256'], [values.balance ?? 0n]),
  };
  return {
    chainId: 56,
    getBalance: async () => 0n,
    getTransactionCount: async () => 0,
    call: async (r: CallRequest) => bySelector[(r.data ?? '').slice(0, 10)] ?? '0x',
    estimateGas: async () => 0n,
    getFeeData: async () => ({ gasPrice: 1n, maxFeePerGas: null, maxPriorityFeePerGas: null }),
    sendRawTransaction: async () => '0x',
    getTransactionReceipt: async () => null,
  };
}

describe('fetchToken (custom token by address)', () => {
  it('🔒 reads symbol/decimals/name FROM CHAIN, not from a pasted label', async () => {
    const info = await fetchToken(tokenRpc({ decimals: 6, symbol: 'tUSD', name: 'Test USD' }), TOKEN);
    expect(info).toEqual({ address: getAddress(TOKEN), symbol: 'tUSD', name: 'Test USD', decimals: 6 });
  });

  it('rejects a non-address', async () => {
    await expect(fetchToken(tokenRpc({ decimals: 18, symbol: 'X', name: 'X' }), 'nope')).rejects.toThrow();
  });

  it('rejects an implausible decimals value (not an ERC-20)', async () => {
    await expect(
      fetchToken(tokenRpc({ decimals: 99, symbol: 'X', name: 'X' }), TOKEN),
    ).rejects.toThrow();
  });

  it('reads a balance', async () => {
    const bal = await tokenBalance(tokenRpc({ decimals: 18, symbol: 'X', name: 'X', balance: 123n }), TOKEN, OWNER);
    expect(bal).toBe(123n);
  });
});

describe('🔒 decimals-safe token send', () => {
  it('scales the amount by the token decimals, not 18', () => {
    // A 6-decimal token: "25" → 25_000_000, NOT 25e18.
    const amount = parseAmount('25', 6);
    expect(amount).toBe(25_000_000n);
    const intent = tokenTransferIntent(56, TOKEN, OWNER, amount, 0, 60_000n, 1n);
    const action = decodeAction(intent.to, intent.value, intent.data);
    expect(action).toMatchObject({ kind: 'transfer', amount: 25_000_000n });
  });
});
