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
  /**
   * Packaged artwork path, resolved against the extension root. Optional and ADDRESS-keyed by
   * construction — a token without one renders as text, never a broken image.
   * 🔒 Never a remote URL, and never read from chain or from a stored entry: fetching a per-token
   * logo would tell a third party exactly which tokens this wallet holds.
   */
  readonly logo?: string;
  /** Where the address was taken from, for the {@link CURATED_TOKENS} audit trail. */
  readonly source?: string;
  /** ISO date this entry was last read back from chain by `pnpm tokens:verify`. */
  readonly verifiedAt?: string;
  /** Always shown on the token list, even at a zero balance. */
  readonly pinned?: boolean;
}

/**
 * 🔒 Curated tokens, per chain. Every address below was read back from chain on its `verifiedAt`
 * date — `getCode` non-empty, `symbol()` and `decimals()` matching this table exactly — and
 * `pnpm tokens:verify` re-proves it on demand. A wrong address or wrong decimals is a fund-loss bug,
 * so nothing here is copied from memory or from a blog post.
 *
 * ⚠️ DECIMALS ARE NOT UNIFORM ACROSS CHAINS. USDT is 18 on BSC and 6 on Ethereum and Polygon.
 * Assuming 18 overstates a 6-decimal balance a trillionfold, which is why every entry carries its
 * own value and `usdFromUnits`/`formatAmount` take it per token rather than defaulting.
 *
 * ⚠️ `symbol` MUST match what the contract returns, not what reads nicely — `tokens:verify`
 * asserts equality, and the human label belongs in `name`. Polygon's Tether contract genuinely
 * reports `USDT0`.
 *
 * 🔒 Testnet (97) is intentionally EMPTY. No invented addresses: testnet tokens are added by
 * address, and QNC does not exist on 97.
 */
/** The date every address in {@link CURATED_TOKENS} was last read back from chain. */
const VERIFIED = '2026-08-18';

export const CURATED_TOKENS: Readonly<Record<ChainId, readonly TokenInfo[]>> = {
  56: [
    { address: '0xaB971AF77039e52F69961F60c2F1038cab139d25', symbol: 'QNC', name: 'QNovaa', decimals: 18, pinned: true, source: 'QNovaa deployment', verifiedAt: VERIFIED },
    { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18, pinned: true, source: 'Tether official docs', verifiedAt: VERIFIED },
    { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18, pinned: true, source: 'Binance-Peg, PancakeSwap default list', verifiedAt: VERIFIED },
  ],
  97: [], // 🔒 testnet: no invented addresses — custom-token-by-address only
  1: [
    { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether USD', decimals: 6, pinned: true, source: 'Tether official docs', verifiedAt: VERIFIED },
    { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6, pinned: true, source: 'Circle official docs', verifiedAt: VERIFIED },
  ],
  137: [
    // ⚠️ Reports `USDT0`, not `USDT`. Tether's Polygon contract really does return that symbol;
    // `tokens:verify` asserts chain truth, so "fixing" this to USDT would fail the verifier.
    { address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', symbol: 'USDT0', name: 'Tether USD', decimals: 6, pinned: true, source: 'Tether official docs', verifiedAt: VERIFIED },
    { address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', symbol: 'USDC', name: 'USD Coin', decimals: 6, pinned: true, source: 'Circle native USDC on Polygon', verifiedAt: VERIFIED },
    // ⚠️ NOT pinned, and deliberately so. This is bridged USDC.e — a DIFFERENT contract that also
    // reports `USDC`, a real same-chain symbol collision. Curating it means a holder sees their
    // balance instead of a wrong `0.0`; leaving it unpinned means someone who holds none never sees
    // two identical-looking USDC rows. The disambiguation lives in `name`.
    { address: '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', symbol: 'USDC', name: 'USD Coin (bridged)', decimals: 6, source: 'Polygon PoS bridge (USDC.e)', verifiedAt: VERIFIED },
  ],
};

/** Every curated entry on `chainId` that is shown even at a zero balance. */
export function pinnedTokens(chainId: ChainId): readonly TokenInfo[] {
  return CURATED_TOKENS[chainId].filter((t) => t.pinned === true);
}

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
