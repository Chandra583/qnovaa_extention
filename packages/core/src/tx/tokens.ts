/**
 * BEP-20 token registry + on-chain metadata (task 1.5.4).
 *
 * 🔒 A WRONG TOKEN ADDRESS OR WRONG DECIMALS IS A FUND-LOSS BUG. So:
 *   - The curated list is PER CHAIN. Mainnet (56) ships the canonical BSC addresses; testnet (97)
 *     ships NOTHING — testnet tokens are added by address (nothing invented).
 *   - Decimals are read FROM CHAIN for custom tokens, never assumed. Amount math is bigint at the
 *     token's real decimals (rules.md §1: no floats near money).
 */
import { Interface, getAddress } from 'ethers';
import type { ChainId } from '../chains/registry';
import type { RpcProvider } from '../rpc/provider';
import { ERC20, checksumAddress } from './build';
import { MAX_NAME_LENGTH, MAX_SYMBOL_LENGTH, isValidDecimals } from './bounds';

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
 * Some pre-ERC-20-standard tokens (MKR is the canonical example) declare `symbol()`/`name()` as
 * `bytes32` rather than `string`. Decoding those with the string ABI throws, so a wallet that only
 * knows the modern shape simply cannot import them.
 */
const ERC20_BYTES32 = new Interface([
  'function symbol() view returns (bytes32)',
  'function name() view returns (bytes32)',
]);

/**
 * Decodes a `symbol()`/`name()` result that may be either `string` or `bytes32`.
 *
 * 🔒 Returns null rather than throwing: a token with an unreadable name is still importable —
 * `decimals` is the field that must be right, because it decides where the decimal point lands.
 * Trailing NUL padding is stripped, since `bytes32` is a fixed-width field.
 */
function decodeText(fn: 'symbol' | 'name', result: string): string | null {
  try {
    return decodeRead<string>(fn, result);
  } catch {
    // not a `string` return — try the legacy bytes32 shape before giving up
  }
  try {
    const raw = ERC20_BYTES32.decodeFunctionResult(fn, result)[0] as string;
    // 🔒 TextDecoder, not Buffer: `packages/core` is platform-free and must run in the extension
    // popup and the crypto worker, neither of which has Node globals.
    const bytes = new Uint8Array(
      (raw.slice(2).match(/../gu) ?? []).map((byte) => Number.parseInt(byte, 16)),
    );
    const text = new TextDecoder().decode(bytes).replace(/\0+$/u, '');
    return text === '' ? null : text;
  } catch {
    return null;
  }
}

/** Trims an attacker-controlled string to its bound; null and empty both become null. */
function bounded(value: string | null, max: number): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' || trimmed.length > max ? null : trimmed;
}

/** Thrown when a pasted address cannot be trusted as a token. `reason` is safe to show a user. */
export class TokenImportError extends Error {
  constructor(readonly reason: 'not-a-contract' | 'no-decimals' | 'bad-decimals' | 'unreadable') {
    super(`token import failed: ${reason}`);
    this.name = 'TokenImportError';
  }
}

/** True when `address` has deployed bytecode — i.e. it could be a token at all. */
export async function isContract(rpc: RpcProvider, address: string): Promise<boolean> {
  const code = await rpc.getCode(checksumAddress(address));
  return code !== '0x' && code.length > 2;
}

/**
 * Fetches a custom token's metadata from chain (task 1.5.4.1, hardened in 1.11.2).
 *
 * 🔒 The user pastes an address and the wallet reads symbol/decimals/name from the CONTRACT so they
 * can confirm this is the token they meant — a pasted symbol is never trusted, because `symbol()`
 * is attacker-controlled free text and anyone can deploy a "USDT".
 *
 * Four things this does that the original did not, each of which was a real failure:
 *
 * 1. 🔒 **Checks for code first.** Calling a method on an address with NO contract SUCCEEDS at the
 *    EVM level and returns empty data — so without this, a plain wallet address (a mistyped
 *    recipient, say) would decode as a token with garbage metadata instead of being rejected.
 * 2. 🔒 **Reads each field independently.** The three calls used to share one `Promise.all`, so a
 *    token with an unreadable `name()` failed the whole import even though the name is cosmetic.
 *    Only `decimals` is load-bearing; symbol and name degrade to a placeholder.
 * 3. **Handles `bytes32` symbols.** MKR-era tokens return `bytes32`, which the string ABI cannot
 *    decode — those tokens were simply un-importable.
 * 4. 🔒 **Bounds the strings.** `symbol()`/`name()` are attacker-controlled and unbounded on chain.
 */
export async function fetchToken(rpc: RpcProvider, address: string): Promise<TokenInfo> {
  const token = checksumAddress(address); // 🔒 EIP-55; throws on a bad address

  if (!(await isContract(rpc, token))) {
    throw new TokenImportError('not-a-contract');
  }

  // 🔒 `allSettled`, not `all`: one unreadable cosmetic field must not sink the import.
  const [decimalsRes, symbolRes, nameRes] = await Promise.allSettled([
    readCall(rpc, token, 'decimals'),
    readCall(rpc, token, 'symbol'),
    readCall(rpc, token, 'name'),
  ]);

  if (decimalsRes.status !== 'fulfilled') {
    // 🔒 No decimals means no safe way to scale an amount. Refuse rather than assume 18 —
    // assuming 18 for a 6-decimal token overstates a balance a trillionfold.
    throw new TokenImportError('no-decimals');
  }

  let decimals: number;
  try {
    decimals = Number(decodeRead<bigint>('decimals', decimalsRes.value));
  } catch {
    throw new TokenImportError('no-decimals');
  }
  if (!isValidDecimals(decimals)) {
    throw new TokenImportError('bad-decimals');
  }

  const symbol = bounded(
    symbolRes.status === 'fulfilled' ? decodeText('symbol', symbolRes.value) : null,
    MAX_SYMBOL_LENGTH,
  );
  const name = bounded(
    nameRes.status === 'fulfilled' ? decodeText('name', nameRes.value) : null,
    MAX_NAME_LENGTH,
  );

  if (symbol === null) {
    // A token with no readable symbol at all is not something we can show a user safely —
    // every surface identifies an asset by its ticker.
    throw new TokenImportError('unreadable');
  }

  return { address: token, symbol, name: name ?? symbol, decimals };
}

/**
 * Whether `candidate` wears the symbol of a DIFFERENT curated contract on the same chain.
 *
 * 🔒 THE SPOOF CHECK. `symbol()` is free text a deployer chooses, so the cheapest attack on a
 * wallet is to deploy a contract returning "USDT" and get it into someone's token list, where it
 * sits next to their real holdings looking identical. Curation is what distinguishes them, and
 * curation is keyed on ADDRESS — so a symbol that matches a curated entry while the address does
 * not is exactly the shape of that attack, and the user has to be told before they send anything.
 *
 * Returns the curated token being impersonated, or null. Comparison is case-insensitive because
 * "usdt" and "USDT" are equally convincing at a glance.
 */
export function findSymbolCollision(chainId: ChainId, candidate: TokenInfo): TokenInfo | null {
  const symbol = candidate.symbol.trim().toLowerCase();
  const address = candidate.address.toLowerCase();
  return (
    CURATED_TOKENS[chainId].find(
      (t) => t.symbol.toLowerCase() === symbol && t.address.toLowerCase() !== address,
    ) ?? null
  );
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
