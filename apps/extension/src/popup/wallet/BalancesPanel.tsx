/**
 * Multi-chain balance dashboard (task 1.6.2 / 1.6.3).
 * Shows the active chain's native balance prominently, then read-only balances on the other chains.
 * Cached-first (instant), then refreshed. 🔒 ETH/Polygon carry a "read-only" badge — you hold value
 * there but can only SEND on BSC (the worker refuses to sign for the others; isSignCapable).
 *
 * 🔒 No fiat: a price API call leaks which assets a user holds (product.md privacy). Amounts only.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { NATIVE_DECIMALS, formatAmount, isSignCapable, type ChainId } from '@qnovaa/core';
import type { StorageAdapter } from '@qnovaa/core';
import { DEFAULT_CHAIN_ID, chainConfig, providerFor } from '../../config/chains';
import { cachedBalances, refreshBalances, type ChainBalance } from '../tx/balances';
import { Badge } from '../ui';

/** BSC (active) + the two read-only chains the step names. */
const DASHBOARD_CHAINS: readonly ChainId[] = [DEFAULT_CHAIN_ID, 1, 137];

/** Trims a balance to a readable number of places without losing that it's non-zero. */
function short(wei: string): string {
  const full = formatAmount(BigInt(wei), NATIVE_DECIMALS);
  const [int, frac = ''] = full.split('.');
  return frac ? `${int}.${frac.slice(0, 4)}` : (int ?? '0');
}

export function BalancesPanel({
  storage,
  address,
}: {
  storage: StorageAdapter;
  address: string;
}): ReactElement {
  const [balances, setBalances] = useState<ChainBalance[]>([]);

  const load = useCallback(async (): Promise<void> => {
    // cached-first, so the dashboard is never blank on open…
    setBalances(await cachedBalances(storage, address, DASHBOARD_CHAINS));
    // …then refresh in the background.
    try {
      setBalances(await refreshBalances(storage, providerFor, address, DASHBOARD_CHAINS, Date.now()));
    } catch {
      /* keep the cached values on a network failure */
    }
  }, [address, storage]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = balances.find((b) => b.chainId === DEFAULT_CHAIN_ID);
  const activeCfg = chainConfig(DEFAULT_CHAIN_ID);

  return (
    <div className="stack">
      {/* active chain — the one you can spend on */}
      <div className="balance-hero">
        <span className="balance-hero__amt" data-testid="active-balance">
          {active ? short(active.wei) : '—'}
        </span>
        <span className="balance-hero__sym">{activeCfg.nativeSymbol}</span>
        <span className="faint" style={{ display: 'block', marginTop: 2 }}>
          {activeCfg.name}
        </span>
      </div>

      {/* read-only chains */}
      <ul className="balances" data-testid="balances-list">
        {balances
          .filter((b) => b.chainId !== DEFAULT_CHAIN_ID)
          .map((b) => {
            const cfg = chainConfig(b.chainId);
            return (
              <li key={b.chainId} className="balances__row" data-testid={`balance-${String(b.chainId)}`}>
                <span className="balances__chain">
                  {cfg.name}
                  {!isSignCapable(b.chainId) && (
                    <Badge tone="neutral">Read-only</Badge>
                  )}
                </span>
                <span className="mono">
                  {short(b.wei)} {cfg.nativeSymbol}
                </span>
              </li>
            );
          })}
      </ul>
    </div>
  );
}
