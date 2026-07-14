/**
 * RPC endpoint configuration (task 1.5.1, decision D).
 *
 * 🔒 THE ONLY PLACE IN THE EXTENSION WHERE AN RPC URL MAY APPEAR. rules.md §1 bans hardcoding
 * RPC URLs in components; all access goes through the `RpcProvider` abstraction, which is
 * constructed from this file and injected. If you find yourself typing "https://" into a
 * component, the answer is here instead.
 *
 * 🔒 PUBLIC ENDPOINTS ONLY (decision D). No API keys — a key in client code is a key you have
 * published, and it also turns every user's traffic into an identifiable stream. Paid/private
 * RPC is a config swap later, never a code change.
 *
 * Overridable per-environment via `VITE_RPC_*` (see `.env.example`); the defaults below are the
 * documented public endpoints, listed in failover order (official → publicnode → llamarpc).
 */
import type { ChainRpcUrls } from '@qnovaa/core';

/** Splits a comma-separated env override into an ordered URL list. */
function fromEnv(value: string | undefined): readonly string[] | null {
  if (value === undefined || value.trim() === '') {
    return null;
  }
  const urls = value
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
  return urls.length > 0 ? urls : null;
}

/** Public, keyless endpoints in failover order. */
const DEFAULTS: ChainRpcUrls = {
  56: [
    'https://bsc-dataseed.bnbchain.org',
    'https://bsc-rpc.publicnode.com',
    'https://binance.llamarpc.com',
  ],
  97: [
    'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    'https://bsc-testnet-rpc.publicnode.com',
  ],
  // 🔒 READ-ONLY chains (rules.md §1): the worker rejects sign requests for these. They are
  // here for balances only (task 1.6) — the allowlist is enforced in the worker, not by omission.
  1: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'],
  137: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.llamarpc.com'],
};

/** Resolves the RPC URL list per chain: env override where present, public default otherwise. */
export function rpcUrls(): ChainRpcUrls {
  const env = import.meta.env;
  return {
    56: fromEnv(env.VITE_RPC_BSC) ?? DEFAULTS[56],
    97: fromEnv(env.VITE_RPC_BSC_TESTNET) ?? DEFAULTS[97],
    1: fromEnv(env.VITE_RPC_ETH) ?? DEFAULTS[1],
    137: fromEnv(env.VITE_RPC_POLYGON) ?? DEFAULTS[137],
  };
}
