/**
 * Chain registry (phases.md 1.5.1).
 * 🔒 `signCapable` is the DATA the worker's allowlist keys off (task 1.5.3). Pin it here: if
 * someone ever flips ETH or Polygon to sign-capable, this fails before any key is touched.
 */
import { describe, expect, it } from 'vitest';
import { createChainRegistry } from './registry';
import type { ChainRpcUrls } from './registry';

const URLS: ChainRpcUrls = {
  56: ['https://bsc.example'],
  97: ['https://bsc-testnet.example'],
  1: ['https://eth.example'],
  137: ['https://polygon.example'],
};

describe('createChainRegistry', () => {
  const chains = createChainRegistry(URLS);

  it('registers exactly the four MVP chains', () => {
    expect([...chains.keys()].sort((a, b) => a - b)).toEqual([1, 56, 97, 137]);
  });

  it('🔒 ONLY BSC (56) and BSC testnet (97) are sign-capable', () => {
    expect(chains.get(56)?.signCapable).toBe(true);
    expect(chains.get(97)?.signCapable).toBe(true);
  });

  it('🔒 Ethereum (1) and Polygon (137) are READ-ONLY — the worker must reject sign requests', () => {
    // rules.md §1: "ETH (1) and Polygon (137) are READ-ONLY; the worker must reject sign
    // requests for them." This flag is how the worker knows. Do not flip it.
    expect(chains.get(1)?.signCapable).toBe(false);
    expect(chains.get(137)?.signCapable).toBe(false);
  });

  it('injects the RPC list per chain — 🔒 never hardcoded in core', () => {
    expect(chains.get(97)?.rpcUrls).toEqual(['https://bsc-testnet.example']);
    expect(chains.get(56)?.rpcUrls).toEqual(['https://bsc.example']);
  });

  it('carries the metadata the UI needs (symbol, explorer) without any URL in a component', () => {
    expect(chains.get(97)?.nativeSymbol).toBe('tBNB');
    expect(chains.get(56)?.nativeSymbol).toBe('BNB');
    expect(chains.get(97)?.explorerUrl).toBe('https://testnet.bscscan.com');
  });
});
