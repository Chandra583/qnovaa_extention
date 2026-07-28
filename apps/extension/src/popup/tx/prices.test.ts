/**
 * USD price lookup (phases.md 1.6.3 / FR-3.3).
 *
 * 🔒 The two load-bearing tests: testnet has NO price entry (so no code path can attach a dollar
 * value to worthless test coins), and the wei→USD conversion stays in bigint — rules.md §1 bans
 * floating point in value math, and this is a number people make decisions about.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StorageAdapter } from '@qnovaa/core';
import {
  cachedPrices,
  clearPrices,
  priceIdFor,
  refreshPrices,
  tokenPriceIdFor,
  usdFromUnits,
  usdFromWei,
} from './prices';

function memStorage(seed?: Record<string, string>): StorageAdapter {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
}

const ONE = 10n ** 18n;

describe('priceIdFor', () => {
  it('maps the chains whose native coin has a real market price', () => {
    expect(priceIdFor(56)).toBe('binancecoin');
    expect(priceIdFor(1)).toBe('ethereum');
    expect(priceIdFor(137)).toBe('matic-network');
  });

  it('🔒 BSC TESTNET has NO price — tBNB is worthless, and testnet is the DEFAULT network', () => {
    // The absence of this entry is the entire testnet-suppression mechanism. If someone ever adds
    // a mapping for 97, every balance on the network we tell users to experiment on grows a fake
    // dollar value. There is no toggle for this and there should not be.
    expect(priceIdFor(97)).toBeUndefined();
  });
});

describe('usdFromWei', () => {
  it('converts a whole coin at a round price', () => {
    expect(usdFromWei(ONE, 600)).toBe('$600.00');
  });

  it('converts a fractional balance to cents', () => {
    expect(usdFromWei(ONE / 100n, 612.34)).toBe('$6.12');
  });

  it('🔒 stays exact on a large balance — the float path loses precision here', () => {
    // 1,000,000 coins at $612.34. `Number(formatEther(wei)) * price` drifts; bigint does not.
    expect(usdFromWei(ONE * 1_000_000n, 612.34)).toBe('$612340000.00');
  });

  it('🔒 says "<$0.01" for dust rather than "$0.00" — the latter reads as "you have nothing"', () => {
    expect(usdFromWei(1_000_000_000n, 600)).toBe('<$0.01'); // 1 gwei of a $600 coin
  });

  it('renders a true zero as $0.00', () => {
    expect(usdFromWei(0n, 600)).toBe('$0.00');
  });

  it('🔒 refuses a nonsense price instead of rendering NaN next to a balance', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
      expect(usdFromWei(ONE, bad), `${String(bad)} produced a value`).toBeUndefined();
    }
  });
});

describe('refreshPrices', () => {
  it('🔒 makes exactly ONE aggregate request for all coins (1.6.3), never one per chain', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ binancecoin: { usd: 600 } }));
    });

    await refreshPrices(memStorage());

    expect(calls).toHaveLength(1);
    // The request asks for every supported coin regardless of what the user holds — so its shape
    // discloses nothing about this wallet.
    const { url, init } = calls[0] ?? { url: '', init: undefined };
    expect(url).toContain('binancecoin');
    expect(url).toContain('ethereum');
    expect(url).toContain('matic-network');
    // 🔒 …and carries no ambient credentials.
    expect(init?.credentials).toBe('omit');
    vi.unstubAllGlobals();
  });

  it('falls back to the cache on a network failure — a price error must never blank a balance', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const storage = memStorage({ 'qnovaa.prices.v1': JSON.stringify({ binancecoin: 590 }) });

    expect(await refreshPrices(storage)).toEqual({ binancecoin: 590 });
    vi.unstubAllGlobals();
  });

  it('falls back to the cache on a non-OK response (rate limit)', async () => {
    vi.stubGlobal('fetch', async () => new Response('rate limited', { status: 429 }));
    const storage = memStorage({ 'qnovaa.prices.v1': JSON.stringify({ ethereum: 3000 }) });

    expect(await refreshPrices(storage)).toEqual({ ethereum: 3000 });
    vi.unstubAllGlobals();
  });

  it('🔒 drops a malformed entry rather than caching NaN', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ binancecoin: { usd: 'six hundred' }, ethereum: { usd: 3000 } })),
    );
    const storage = memStorage();

    expect(await refreshPrices(storage)).toEqual({ ethereum: 3000 });
    vi.unstubAllGlobals();
  });
});

describe('clearPrices', () => {
  it('removes the cache key on wipe — no residue, even of public data', async () => {
    const storage = memStorage({ 'qnovaa.prices.v1': JSON.stringify({ binancecoin: 600 }) });
    await clearPrices(storage);
    expect(await cachedPrices(storage)).toEqual({});
  });
});

describe('tokenPriceIdFor', () => {
  const USDT_BSC = '0x55d398326f99059fF775485246999027B3197955';
  const FAKE = '0x1234567890AbcdEF1234567890aBcdef12345678';

  it('prices a verified curated contract on mainnet', () => {
    expect(tokenPriceIdFor(56, USDT_BSC)).toBe('tether');
  });

  it('is case-insensitive on the contract address', () => {
    expect(tokenPriceIdFor(56, USDT_BSC.toLowerCase())).toBe('tether');
  });

  it('🔒 REFUSES an unknown contract — a lookalike claiming "USDT" gets NO dollar value', () => {
    // The attack this blocks: deploy a contract whose symbol() returns "USDT", get the user to add
    // it by address, and let the wallet paint a real dollar figure on it. Pricing keys off the
    // CONTRACT, never the symbol, so a counterfeit shows its amount and no value.
    expect(tokenPriceIdFor(56, FAKE)).toBeUndefined();
  });

  it('🔒 prices NOTHING on testnet — its "USDT" is somebody\'s test deployment', () => {
    expect(tokenPriceIdFor(97, USDT_BSC)).toBeUndefined();
    expect(tokenPriceIdFor(97, FAKE)).toBeUndefined();
  });
});

describe('usdFromUnits', () => {
  it('🔒 honours the TOKEN\'S decimals — assuming 18 overstates a 6-decimal balance a trillionfold', () => {
    // 100 USDT at 6 decimals (Ethereum-style) is 100_000000, not 1e-10 of a coin.
    expect(usdFromUnits(100_000_000n, 6, 1)).toBe('$100.00');
    // The same raw integer read as 18 decimals is dust — the bug this guards.
    expect(usdFromUnits(100_000_000n, 18, 1)).toBe('<$0.01');
  });

  it('🔒 rejects a nonsense decimals value rather than rendering a wrong number', () => {
    for (const bad of [-1, 1.5, 37, Number.NaN]) {
      expect(usdFromUnits(1n, bad, 1), `decimals ${String(bad)} produced a value`).toBeUndefined();
    }
  });
});
