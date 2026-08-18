/**
 * BEP-20 token balances for the dashboard (founder-requested 2026-07-28, task 1.6.5).
 *
 * The dashboard listed native coins only, so a user holding USDT saw a wallet that appeared empty.
 * This reads `balanceOf` for the tokens we already know about on the ACTIVE chain — the chain you
 * can actually send from — and the panel renders them under the native hero.
 *
 * 🔒 NO ADDRESS IS INVENTED HERE. The token set is exactly `curatedTokens(chainId)` (verified
 * contracts, SECURITY.md §3) plus what the user themselves added by pasting a contract. Nothing
 * discovers tokens by scanning, which would mean trusting an indexer's idea of what you hold — and
 * airdropped scam tokens are the standard payload of that trust.
 *
 * 🔒 Active chain only. Fanning `balanceOf` across four chains × N tokens turns a dashboard open
 * into a burst of RPC calls; the active chain is where the money is spendable and where the user is
 * looking. `balances.ts` already notes multicall3 as the documented next step if this grows.
 *
 * 🔒 Main-thread only (ADR-014).
 */
import {
  ERC20,
  checksumAddress,
  curatedTokens,
  hasMulticall3,
  multicall,
  tokenBalance,
  type RpcProvider,
  type StorageAdapter,
  type TokenInfo,
} from '@qnovaa/core';
import { readTokens } from '../settings/tokens';
import type { ActiveChainId } from '../settings/network';

/** One token's balance for the viewing account. */
export interface TokenBalance {
  readonly token: TokenInfo;
  /** Raw on-chain units as a decimal string (JSON can't hold bigint). Format at the token's decimals. */
  readonly raw: string;
  /** True when the user added this contract themselves — shown even at zero, because they asked for it. */
  readonly userAdded: boolean;
}

/**
 * The tokens we will look up on `chainId`: curated first, then the user's own additions.
 *
 * 🔒 Deduplicated by lowercased address, curated winning. A user-added entry claiming a curated
 * contract must not shadow the curated record — the curated one carries the symbol and decimals we
 * verified, and decimals decide where the decimal point goes on a transfer.
 */
export async function tokensFor(
  storage: StorageAdapter,
  chainId: ActiveChainId,
): Promise<{ token: TokenInfo; userAdded: boolean }[]> {
  const seen = new Set<string>();
  const out: { token: TokenInfo; userAdded: boolean }[] = [];

  for (const token of curatedTokens(chainId)) {
    seen.add(token.address.toLowerCase());
    out.push({ token, userAdded: false });
  }
  for (const token of await readTokens(storage, chainId)) {
    if (!seen.has(token.address.toLowerCase())) {
      seen.add(token.address.toLowerCase());
      out.push({ token, userAdded: true });
    }
  }
  return out;
}

/**
 * One `balanceOf` per token, in parallel — the pre-1.11.3 path, kept as the fallback.
 *
 * 🔒 A token whose call reverts (wrong chain, self-destructed contract, hostile implementation) is
 * simply omitted. One bad contract must never take the dashboard down with it.
 */
async function fetchTokenBalancesIndividually(
  rpc: RpcProvider,
  tokens: readonly { token: TokenInfo; userAdded: boolean }[],
  owner: string,
): Promise<TokenBalance[]> {
  const results = await Promise.all(
    tokens.map(async ({ token, userAdded }): Promise<TokenBalance | null> => {
      try {
        const raw = await tokenBalance(rpc, token.address, owner);
        return { token, raw: raw.toString(), userAdded };
      } catch {
        return null;
      }
    }),
  );
  return results.filter((b): b is TokenBalance => b !== null);
}

/**
 * Reads `balanceOf` for each token, dropping any that fail.
 *
 * Batches through Multicall3 where it is deployed (1.11.3) — one round-trip instead of one per
 * token, which matters because these go to public keyless endpoints that rate-limit.
 *
 * 🔒 THE DROP-ONE-BAD-TOKEN CONTRACT IS PRESERVED, and it is why `aggregate3` is the only
 * acceptable batching primitive: plain `aggregate` reverts the entire batch on any inner failure,
 * turning one hostile contract into a blank dashboard. Each result is also decoded inside its own
 * try/catch, because a call can report success and still return bytes that are not a uint256.
 *
 * 🔒 Falls back to the per-token path if the batch itself fails — a chain without Multicall3, an
 * endpoint that rejects the larger call, or a node having a bad day must degrade to slower, not to
 * empty. An empty dashboard reads to a user as "my funds are gone".
 */
export async function fetchTokenBalances(
  rpc: RpcProvider,
  tokens: readonly { token: TokenInfo; userAdded: boolean }[],
  owner: string,
): Promise<TokenBalance[]> {
  if (tokens.length === 0) {
    return [];
  }
  if (!hasMulticall3(rpc.chainId)) {
    return fetchTokenBalancesIndividually(rpc, tokens, owner);
  }

  let results;
  try {
    results = await multicall(
      rpc,
      tokens.map(({ token }) => ({
        target: token.address,
        callData: ERC20.encodeFunctionData('balanceOf', [checksumAddress(owner)]),
      })),
    );
  } catch {
    return fetchTokenBalancesIndividually(rpc, tokens, owner);
  }

  const out: TokenBalance[] = [];
  results.forEach((result, i) => {
    const entry = tokens[i];
    if (entry === undefined || result.data === null) {
      return;
    }
    try {
      const raw = ERC20.decodeFunctionResult('balanceOf', result.data)[0] as bigint;
      out.push({ token: entry.token, raw: raw.toString(), userAdded: entry.userAdded });
    } catch {
      // 🔒 A contract that answered with something that is not a uint256 is dropped, exactly as a
      // reverting one is. Never a throw here: that would lose the whole batch.
    }
  });
  return out;
}

/**
 * What the dashboard should actually list.
 *
 * Non-zero balances, plus every token the user added themselves even at zero — they pasted that
 * contract deliberately, and hiding it reads as the wallet having lost it. Curated tokens at zero
 * stay hidden, or every BSC user opens to four lines of "0.0".
 */
export function visibleBalances(balances: readonly TokenBalance[]): TokenBalance[] {
  return balances.filter((b) => b.userAdded || BigInt(b.raw) > 0n);
}
