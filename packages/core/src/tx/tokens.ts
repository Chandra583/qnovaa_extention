/**
 * BEP-20 token registry + on-chain metadata (task 1.5.4).
 *
 * 🔒 A WRONG TOKEN ADDRESS OR WRONG DECIMALS IS A FUND-LOSS BUG. So:
 *   - The curated list is PER CHAIN. Mainnet (56) ships the canonical BSC addresses; testnet (97)
 *     ships NOTHING — testnet tokens are added by address (nothing invented).
 *   - Decimals are read FROM CHAIN for custom tokens, never assumed. Amount math is bigint at the
 *     token's real decimals (rules.md §1: no floats near money).
 */
import { getAddress } from 'ethers';
import type { ChainId } from '../chains/registry';
import type { RpcProvider } from '../rpc/provider';
import { ERC20, checksumAddress } from './build';

export interface TokenInfo {
  readonly address: string;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
}

/**
 * 🔒 Curated tokens, per chain. ⚠️ FOUNDER: verify these mainnet addresses before mainnet ships.
 * BSC stablecoins are all 18-decimal (unlike Ethereum's 6-decimal USDT/USDC).
 * Testnet (97) is intentionally empty — add testnet tokens by address.
 */
export const CURATED_TOKENS: Readonly<Record<ChainId, readonly TokenInfo[]>> = {
  56: [
    { address: '0xaB971AF77039e52F69961F60c2F1038cab139d25', symbol: 'QNC', name: 'QNovaa', decimals: 18 },
    { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18 },
    { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18 },
    { address: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', symbol: 'BUSD', name: 'BUSD Token', decimals: 18 },
  ],
  97: [], // 🔒 testnet: no invented addresses — custom-token-by-address only
  1: [],
  137: [],
};

export function curatedTokens(chainId: ChainId): readonly TokenInfo[] {
  return CURATED_TOKENS[chainId];
}

/** Decodes a single-value `eth_call` result for a named ERC-20 view function. */
function decodeRead<T>(fn: string, result: string): T {
  return ERC20.decodeFunctionResult(fn, result)[0] as T;
}

async function readCall(rpc: RpcProvider, token: string, fn: string): Promise<string> {
  return rpc.call({ to: token, data: ERC20.encodeFunctionData(fn, []) });
}

/**
 * Fetches a custom token's metadata from chain (task 1.5.4.1). 🔒 The user pastes an address; the
 * wallet reads symbol/decimals/name so they can confirm THIS is the token they meant before sending
 * — never trust a pasted symbol. Throws if the address isn't a readable ERC-20.
 */
export async function fetchToken(rpc: RpcProvider, address: string): Promise<TokenInfo> {
  const token = checksumAddress(address); // 🔒 EIP-55; throws on a bad address
  const [decimalsRaw, symbol, name] = await Promise.all([
    readCall(rpc, token, 'decimals'),
    readCall(rpc, token, 'symbol'),
    readCall(rpc, token, 'name'),
  ]);
  const decimals = Number(decodeRead<bigint>('decimals', decimalsRaw));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('not an ERC-20 token (bad decimals)');
  }
  return {
    address: token,
    symbol: decodeRead<string>('symbol', symbol),
    name: decodeRead<string>('name', name),
    decimals,
  };
}

/** The owner's balance of `token`, in the token's base units. */
export async function tokenBalance(
  rpc: RpcProvider,
  token: string,
  owner: string,
): Promise<bigint> {
  const result = await rpc.call({
    to: getAddress(token),
    data: ERC20.encodeFunctionData('balanceOf', [getAddress(owner)]),
  });
  return decodeRead<bigint>('balanceOf', result);
}
