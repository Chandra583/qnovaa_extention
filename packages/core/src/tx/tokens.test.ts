/**
 * BEP-20 token registry + on-chain metadata (phases.md 1.5.4).
 * 🔒 Curated list is per-chain (no testnet addresses invented); custom tokens read decimals FROM
 * CHAIN so a send is never mis-scaled.
 */
import { describe, expect, it } from 'vitest';
import { AbiCoder, getAddress } from 'ethers';
import { CURATED_TOKENS, curatedTokens, fetchToken, pinnedTokens, tokenBalance } from './tokens';
import type { ChainId } from '../chains/registry';
import { ERC20, tokenTransferIntent, parseAmount } from './build';
import { decodeAction } from './decode';
import type { RpcProvider, CallRequest } from '../rpc/provider';

const OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TOKEN = '0x55d398326f99059fF775485246999027B3197955';
const coder = AbiCoder.defaultAbiCoder();

/** Chains that actually ship curated entries (97 is empty by design). */
const CURATED_CHAINS: readonly ChainId[] = [56, 1, 137];

describe('curated token registry', () => {
  it('🔒 ships mainnet tokens but NO testnet (97) addresses — none invented', () => {
    expect(curatedTokens(56).map((t) => t.symbol)).toEqual(['QNC', 'USDT', 'USDC']);
    // 🔒 Testnet stays empty: QNC does not exist on 97, and inventing an address there would be
    // the same class of bug as getting a mainnet one wrong.
    expect(curatedTokens(97)).toEqual([]);
  });

  it('🔒 BUSD is gone from the defaults (sunset) — a dead stablecoin must not look live', () => {
    for (const chainId of CURATED_CHAINS) {
      expect(curatedTokens(chainId).map((t) => t.symbol)).not.toContain('BUSD');
    }
  });

  it('🔒 every curated address is valid EIP-55 as written, on every chain', () => {
    for (const chainId of CURATED_CHAINS) {
      for (const t of curatedTokens(chainId)) {
        // getAddress throws on a bad checksum, and returns a DIFFERENT string for a lowercased
        // one — so equality here proves the literal in the registry is itself checksummed.
        expect(getAddress(t.address), `${t.symbol} on ${String(chainId)}`).toBe(t.address);
      }
    }
  });

  it('🔒 no address is curated twice on the same chain', () => {
    for (const chainId of CURATED_CHAINS) {
      const seen = curatedTokens(chainId).map((t) => t.address.toLowerCase());
      expect(new Set(seen).size, `duplicate address on ${String(chainId)}`).toBe(seen.length);
    }
  });

  it('🔒 decimals are sane and per-entry — USDT is 18 on BSC but 6 on ETH and Polygon', () => {
    for (const chainId of CURATED_CHAINS) {
      for (const t of curatedTokens(chainId)) {
        expect(Number.isInteger(t.decimals)).toBe(true);
        expect(t.decimals).toBeGreaterThanOrEqual(0);
        expect(t.decimals).toBeLessThanOrEqual(36);
      }
    }
    // The concrete trap this guards: assuming 18 for a 6-decimal token overstates a balance
    // a trillionfold, and decides where the decimal point lands on a transfer.
    const bscUsdt = curatedTokens(56).find((t) => t.symbol === 'USDT');
    const ethUsdt = curatedTokens(1).find((t) => t.symbol === 'USDT');
    expect(bscUsdt?.decimals).toBe(18);
    expect(ethUsdt?.decimals).toBe(6);
  });

  it('🔒 QNC is curated at the verified deployment address', () => {
    const qnc = curatedTokens(56).find((t) => t.symbol === 'QNC');
    expect(qnc?.address).toBe('0xaB971AF77039e52F69961F60c2F1038cab139d25');
    expect(qnc?.decimals).toBe(18);
  });

  it('every curated entry carries its audit trail (source + verifiedAt)', () => {
    for (const chainId of CURATED_CHAINS) {
      for (const t of curatedTokens(chainId)) {
        expect(t.source, `${t.symbol} has no source`).toBeTruthy();
        expect(t.verifiedAt, `${t.symbol} has no verifiedAt`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it('pins the always-visible defaults per chain', () => {
    expect(pinnedTokens(56).map((t) => t.symbol)).toEqual(['QNC', 'USDT', 'USDC']);
    expect(pinnedTokens(1).map((t) => t.symbol)).toEqual(['USDT', 'USDC']);
    // Polygon pins native USDC only; bridged USDC.e is curated but unpinned.
    expect(pinnedTokens(137).map((t) => t.symbol)).toEqual(['USDT0', 'USDC']);
    expect(pinnedTokens(97)).toEqual([]);
  });

  it('🔒 Polygon carries BOTH USDC contracts, and the symbol alone cannot tell them apart', () => {
    // A real same-chain symbol collision: native USDC and bridged USDC.e both return "USDC".
    // Curating both means a USDC.e holder sees their balance instead of a wrong 0.0; only the
    // ADDRESS distinguishes them, which is why nothing trust-bearing may key on symbol.
    const usdcLike = curatedTokens(137).filter((t) => t.symbol === 'USDC');
    expect(usdcLike).toHaveLength(2);
    expect(new Set(usdcLike.map((t) => t.address)).size).toBe(2);
    expect(usdcLike.map((t) => t.name)).toEqual(['USD Coin', 'USD Coin (bridged)']);
    expect(usdcLike.filter((t) => t.pinned === true)).toHaveLength(1);
  });

  it('🔒 stores the symbol the CONTRACT reports, not the one that reads nicely', () => {
    // Tether on Polygon genuinely reports USDT0. tokens:verify asserts equality against chain,
    // so a registry that said "USDT" here would be asserting something the chain does not.
    expect(curatedTokens(137).map((t) => t.symbol)).toContain('USDT0');
    expect(curatedTokens(137).find((t) => t.symbol === 'USDT0')?.name).toBe('Tether USD');
  });

  it('the registry is total over ChainId — a new chain cannot silently have no entry', () => {
    expect(Object.keys(CURATED_TOKENS).map(Number).sort((a, b) => a - b)).toEqual([1, 56, 97, 137]);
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
    getCode: async () => '0xdeadbeef',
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
