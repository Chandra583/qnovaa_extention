/**
 * USD price lookup for native coins — phases.md 1.6.3 (fiat estimate, OPTIONAL and off by default).
 *
 * 🔒 ONE AGGREGATE REQUEST, ALWAYS. phases.md 1.6.3 spells out the requirement: "if enabled, route
 * through a single aggregate endpoint". Per-chain price calls would let the endpoint watch which
 * chains a user actually holds, one request at a time. This asks for every supported coin in one
 * call regardless of what the user owns, so the request shape reveals nothing about the wallet.
 *
 * 🔒 NO API KEY (rules.md §1 — no keys in client code). CoinGecko's public endpoint needs none.
 * 🔒 `credentials: 'omit'` — no cookies, same posture as the history provider (SECURITY.md A7).
 * 🔒 Main-thread only (ADR-014). The crypto worker has no network access and never will.
 *
 * Nothing here runs unless the user turned fiat display on (`fiat-settings.ts`).
 */
import { NATIVE_DECIMALS, type ChainId, type StorageAdapter } from '@qnovaa/core';

const CACHE_KEY = 'qnovaa.prices.v1';
const ENDPOINT = 'https://api.coingecko.com/api/v3/simple/price';

/**
 * chainId → CoinGecko id, for chains whose native coin has a real market price.
 *
 * 🔒 BSC TESTNET (97) IS ABSENT BY DESIGN, and its absence is load-bearing. Testnet is the DEFAULT
 * network (rules.md §1), and tBNB is worthless by construction — printing a dollar figure next to
 * it would attach fake value to play money on the exact chain we tell people to experiment on.
 * There is no toggle for this and there should not be: a testnet coin has no price, so it has no
 * entry, so no code path can render one. `priceIdFor` returning undefined is the whole mechanism.
 */
const PRICE_IDS: Partial<Record<ChainId, string>> = {
  56: 'binancecoin',
  1: 'ethereum',
  137: 'matic-network',
};

/**
 * Curated BSC-mainnet token contract → CoinGecko id.
 *
 * 🔒 KEYED BY CONTRACT ADDRESS, NEVER BY SYMBOL, and this is a fund-safety decision rather than a
 * stylistic one. A symbol is attacker-controlled: anyone can deploy a contract whose `symbol()`
 * returns "USDT", and the user can add it by address. Pricing on symbol would paint a real dollar
 * figure onto a counterfeit token — the wallet would be vouching for it. Only these exact verified
 * contracts get a price; every other token shows its amount and no value, which is the honest answer.
 *
 * Lowercased keys — callers must lowercase before lookup (`tokenPriceIdFor` does).
 * QNC is deliberately absent: it has no market listing, so there is no honest price to show.
 */
const TOKEN_PRICE_IDS: Readonly<Record<string, string>> = {
  '0x55d398326f99059ff775485246999027b3197955': 'tether',
  '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': 'usd-coin',
  '0xe9e7cea3dedca5984780bafc599bd69add087d56': 'binance-usd',
};

/** CoinGecko id → USD price. */
export type UsdPrices = Readonly<Record<string, number>>;

/** The CoinGecko id for a chain's native coin, or undefined when it has no market price (testnet). */
export function priceIdFor(chainId: ChainId): string | undefined {
  return PRICE_IDS[chainId];
}

/**
 * The CoinGecko id for a token contract, or undefined when we will not price it.
 *
 * 🔒 Undefined is the common and correct answer: unknown contract, a token on a chain we do not
 * price (testnet), or a lookalike claiming a curated symbol from a different address.
 */
export function tokenPriceIdFor(chainId: ChainId, contract: string): string | undefined {
  // 🔒 Testnet first: chain 97 has no native price, and its "USDT" is somebody's test deployment.
  if (priceIdFor(chainId) === undefined) {
    return undefined;
  }
  return TOKEN_PRICE_IDS[contract.toLowerCase()];
}

/**
 * Formats a wei amount as a USD string.
 *
 * 🔒 THE AMOUNT MATH STAYS IN BIGINT (rules.md §1 bans floating point in value math). The price
 * itself arrives from JSON as a number — unavoidable, it is what the API returns — so it is
 * converted ONCE to integer micro-dollars, and every operation touching `wei` is bigint from there.
 * A naive `Number(formatEther(wei)) * price` would lose precision on a large balance, and this is a
 * figure people make decisions about.
 */
export function usdFromWei(wei: bigint, usdPerCoin: number): string | undefined {
  return usdFromUnits(wei, NATIVE_DECIMALS, usdPerCoin);
}

/**
 * The decimals-aware form, for BEP-20 tokens.
 *
 * 🔒 `decimals` MUST come from the token record read off-chain, never assumed to be 18. BSC's
 * stablecoins are 18 but Ethereum's USDT/USDC are 6 — hardcoding 18 would overstate a 6-decimal
 * balance by a factor of a trillion. Same class of mistake as `formatAmount` at the wrong decimals,
 * which SECURITY.md treats as a fund-loss bug.
 */
export function usdFromUnits(raw: bigint, decimals: number, usdPerCoin: number): string | undefined {
  if (!Number.isFinite(usdPerCoin) || usdPerCoin <= 0) {
    return undefined;
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    return undefined;
  }
  const priceMicros = BigInt(Math.round(usdPerCoin * 1_000_000));
  const micros = (raw * priceMicros) / 10n ** BigInt(decimals);
  const cents = micros / 10_000n;

  // Honest about dust: a non-zero balance worth less than a cent must not render as "$0.00", which
  // reads as "you have nothing" rather than "you have very little".
  //
  // The predicate is `raw > 0n`, NOT `micros > 0n`. Micro-dollars are themselves a rounding: a
  // balance below ~$0.000001 floors to zero micros and would have printed "$0.00" despite the coins
  // existing. The question being answered is "does this account hold anything?", and only the raw
  // balance can answer it.
  if (cents === 0n) {
    return raw > 0n ? '<$0.01' : '$0.00';
  }
  return `$${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, '0')}`;
}

/** Last-known prices from storage. Public market data — no privacy weight, so it is cached plainly. */
export async function cachedPrices(storage: StorageAdapter): Promise<UsdPrices> {
  const raw = await storage.get(CACHE_KEY);
  if (raw === null) {
    return {};
  }
  try {
    return JSON.parse(raw) as UsdPrices;
  } catch {
    return {};
  }
}

/**
 * Fetches every supported coin's USD price in ONE request, caches it, and returns it.
 *
 * Returns the CACHED map on any failure rather than throwing: a price lookup is decoration on a
 * balance screen, and a rate limit or an offline moment must never blank a balance the user needs
 * to read. The caller renders amounts either way.
 */
export async function refreshPrices(storage: StorageAdapter): Promise<UsdPrices> {
  // 🔒 The FIXED union of every native coin AND every curated token we price — never the set the
  // user actually holds. That is what keeps the request shape identical for every wallet, so the
  // endpoint learns nothing from it. Adding "only ask for what they own" here would be a real
  // optimisation and a real privacy regression; do not.
  const ids = [...new Set([...Object.values(PRICE_IDS), ...Object.values(TOKEN_PRICE_IDS)])].join(',');
  try {
    const response = await fetch(`${ENDPOINT}?ids=${ids}&vs_currencies=usd`, {
      // 🔒 No cookies, no ambient credentials — this is an anonymous read of public market data.
      credentials: 'omit',
    });
    if (!response.ok) {
      return cachedPrices(storage);
    }
    const body = (await response.json()) as Record<string, { usd?: unknown }>;
    const prices: Record<string, number> = {};
    for (const [id, entry] of Object.entries(body)) {
      // Validate rather than trust: a shape change upstream must degrade to "no fiat", never to
      // NaN rendered next to somebody's balance.
      if (typeof entry.usd === 'number' && Number.isFinite(entry.usd)) {
        prices[id] = entry.usd;
      }
    }
    if (Object.keys(prices).length > 0) {
      await storage.set(CACHE_KEY, JSON.stringify(prices));
    }
    return prices;
  } catch {
    return cachedPrices(storage);
  }
}

/** Drops cached prices. 🔒 Called on wipe — no residue, even of public data. */
export async function clearPrices(storage: StorageAdapter): Promise<void> {
  await storage.remove(CACHE_KEY);
}
