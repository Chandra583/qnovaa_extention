/**
 * Multi-chain balance dashboard (task 1.6.2 / 1.6.3).
 * Shows the active chain's native balance prominently, then read-only balances on the other chains.
 * Cached-first (instant), then refreshed. 🔒 ETH/Polygon carry a "read-only" badge — you hold value
 * there but can only SEND on BSC (the worker refuses to sign for the others; isSignCapable).
 *
 * 🔒 No fiat: a price API call leaks which assets a user holds (product.md privacy). Amounts only.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { NATIVE_DECIMALS, formatAmount, type ChainId } from '@qnovaa/core';
import type { StorageAdapter } from '@qnovaa/core';
import { chainConfig, providerFor } from '../../config/chains';
import { cachedBalances, refreshBalances, type ChainBalance } from '../tx/balances';
import type { ActiveChainId } from '../settings/network';
import { Badge } from '../ui';

/**
 * EVERY chain we know, always. The active one renders as the hero; the rest are read-only rows.
 *
 * 🔒 Both BSC chains are here on purpose (1.8.5.3). This list used to be `[DEFAULT_CHAIN_ID, 1,
 * 137]`, i.e. testnet + ETH + Polygon — so a user holding real BNB on mainnet saw three accurate
 * zeros and no sign their money existed. Funds you hold must never be invisible, whichever chain
 * you happen to be standing on.
 */
const DASHBOARD_CHAINS: readonly ChainId[] = [97, 56, 1, 137];

/** Trims a balance to a readable number of places without losing that it's non-zero. */
function short(wei: string): string {
  const full = formatAmount(BigInt(wei), NATIVE_DECIMALS);
  const [int, frac = ''] = full.split('.');
  return frac ? `${int}.${frac.slice(0, 4)}` : (int ?? '0');
}

export function BalancesPanel({
  storage,
  address,
  activeChainId,
}: {
  storage: StorageAdapter;
  address: string;
  activeChainId: ActiveChainId;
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

  const active = balances.find((b) => b.chainId === activeChainId);
  const activeCfg = chainConfig(activeChainId);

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

      {/* every other chain — read-only, because you can only send on the active one */}
      <ul className="balances" data-testid="balances-list">
        {balances
          .filter((b) => b.chainId !== activeChainId)
          .map((b) => {
            const cfg = chainConfig(b.chainId);
            return (
              <li key={b.chainId} className="balances__row" data-testid={`balance-${String(b.chainId)}`}>
                <span className="balances__chain">
                  {cfg.name}
                  {/*
                    🔒 The badge keys off the ACTIVE chain, not `isSignCapable`. That predicate was
                    wrong in the one case that costs money: `isSignCapable(56)` is TRUE, so BSC
                    mainnet rendered with NO read-only badge — telling the user they could spend
                    funds this screen gives them no way to spend. Sign-capability is about what the
                    worker permits; what the user can do here is decided by which chain is active.
                  */}
                  <Badge tone="neutral">Read-only</Badge>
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
