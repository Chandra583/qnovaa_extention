/**
 * Multi-chain balance dashboard (task 1.6.2 / 1.6.3).
 * Shows the active chain's native balance prominently, then read-only balances on the other chains.
 * Cached-first (instant), then refreshed. 🔒 ETH/Polygon carry a "read-only" badge — you hold value
 * there but can only SEND on BSC (the worker refuses to sign for the others; isSignCapable).
 *
 * 🔒 Fiat is OPTIONAL and OFF BY DEFAULT (1.6.3 / FR-3.3): a price API call leaks which assets a
 * user holds, so nothing here reaches the network unless the user switched it on in Settings.
 * With it off — the default — this panel behaves exactly as it always did: amounts only.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { NATIVE_DECIMALS, formatAmount, type ChainId } from '@qnovaa/core';
import type { StorageAdapter } from '@qnovaa/core';
import { chainConfig, providerFor } from '../../config/chains';
import { cachedBalances, refreshBalances, type ChainBalance } from '../tx/balances';
import {
  cachedPrices,
  priceIdFor,
  refreshPrices,
  tokenPriceIdFor,
  usdFromUnits,
  usdFromWei,
  type UsdPrices,
} from '../tx/prices';
import {
  fetchTokenBalances,
  tokensFor,
  type TokenBalance,
} from '../tx/token-balances';
import { readFiatSettings } from '../settings/fiat-settings';
import { removeToken } from '../settings/tokens';
import { TokenRow } from './TokenRow';
import { ImportTokenPanel } from './ImportTokenPanel';
import type { ActiveChainId } from '../settings/network';
import { Badge, Button } from '../ui';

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
  const [prices, setPrices] = useState<UsdPrices>({});
  const [tokens, setTokens] = useState<TokenBalance[]>([]);
  const [showZero, setShowZero] = useState(false);
  const [importing, setImporting] = useState(false);
  const [removedSymbol, setRemovedSymbol] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  /**
   * 🔒 STALE-RESPONSE GUARD. `load` re-runs whenever `activeChainId` changes, and the run it
   * replaces is still in flight — so on a slow network the OLD chain's response can land after the
   * new one and overwrite it. The user switches to mainnet, sees their balance, and then watches it
   * revert to the previous chain's numbers a second later.
   *
   * Found when RPC backoff (1.11.3) made the window wide enough for an e2e spec to catch it; it was
   * always reachable on a slow connection, just rarer. Every `set*` below is gated on the run still
   * being the current one.
   */
  const load = useCallback(async (isCurrent: () => boolean): Promise<void> => {
    // cached-first, so the dashboard is never blank on open…
    const cached = await cachedBalances(storage, address, DASHBOARD_CHAINS);
    if (!isCurrent()) {
      return;
    }
    setBalances(cached);
    // …then refresh in the background.
    try {
      const fresh = await refreshBalances(storage, providerFor, address, DASHBOARD_CHAINS, Date.now());
      if (!isCurrent()) {
        return;
      }
      setBalances(fresh);
    } catch {
      /* keep the cached values on a network failure */
    }
    if (!isCurrent()) {
      return;
    }

    // BEP-20 balances on the ACTIVE chain only (1.6.5). A token whose call fails is dropped by
    // `fetchTokenBalances`, and the whole block is best-effort: no token read may blank the natives.
    try {
      const known = await tokensFor(storage, activeChainId);
      const balances = await fetchTokenBalances(providerFor(activeChainId), known, address);
      if (!isCurrent()) {
        return;
      }
      // 🔒 NOT `visibleBalances()` here. It filters `userAdded || raw > 0n`, which drops a
      // pinned curated token at a zero balance — exactly the row that must always be visible.
      // Home applies its own predicate below, where the pinned set is known.
      setTokens(balances);
    } catch {
      /* leave the previous token rows in place */
    }

    // 🔒 THE GATE. Read the setting BEFORE touching the network — with fiat off (the default) not a
    // single request leaves the machine, which is the whole privacy contract of 1.6.3. Wiring the
    // fetch above this check would "work" identically on screen while silently phoning home for
    // every user who never asked for it.
    const { enabled } = await readFiatSettings(storage);
    if (!isCurrent()) {
      return;
    }
    if (!enabled) {
      setPrices({});
      return;
    }
    const cachedPx = await cachedPrices(storage);
    if (!isCurrent()) {
      return;
    }
    setPrices(cachedPx);
    const freshPx = await refreshPrices(storage);
    if (!isCurrent()) {
      return;
    }
    setPrices(freshPx);
  }, [address, storage, activeChainId]);

  /** The USD line for a balance, or undefined when fiat is off, unpriced (testnet), or unknown. */
  const usd = (chainId: ChainId, wei: string): string | undefined => {
    const id = priceIdFor(chainId);
    const price = id === undefined ? undefined : prices[id];
    return price === undefined ? undefined : usdFromWei(BigInt(wei), price);
  };

  useEffect(() => {
    // The cleanup flips this, so a run superseded by a network switch stops writing state.
    let current = true;
    void load(() => current);
    return () => {
      current = false;
    };
  }, [load]);

  const active = balances.find((b) => b.chainId === activeChainId);
  const activeCfg = chainConfig(activeChainId);

  /**
   * What the list shows (spec §6.2). Deliberately NOT `visibleBalances()`.
   *
   * 🔒 Order is deterministic and never depends on value: pinned curated first in registry order,
   * then other curated, then user-added oldest-first. A list that reorders itself as balances move
   * is disorienting and makes a row's position untrustworthy.
   */
  const show = (t: TokenBalance): boolean =>
    t.userAdded || t.token.pinned === true || BigInt(t.raw) > 0n || showZero;

  const rank = (t: TokenBalance): number => (t.userAdded ? 2 : t.token.pinned === true ? 0 : 1);
  const shown = tokens.filter(show).sort((a, b) => rank(a) - rank(b));
  /** How many rows the toggle is currently withholding: curated, unpinned, and at zero. */
  const hiddenZeroCount = tokens.filter(
    (t) => !t.userAdded && t.token.pinned !== true && BigInt(t.raw) === 0n,
  ).length;

  const onRemoveToken = useCallback(
    (addr: string): void => {
      const gone = tokens.find((t) => t.token.address.toLowerCase() === addr.toLowerCase());
      void removeToken(storage, activeChainId, addr).then(() => {
        setTokens((prev) => prev.filter((t) => t.token.address.toLowerCase() !== addr.toLowerCase()));
        setRemovedSymbol(gone?.token.symbol ?? null);
      });
    },
    [storage, activeChainId, tokens],
  );

  return (
    <div className="stack">
      {/* active chain — the one you can spend on */}
      <div className="balance-hero">
        <span className="balance-hero__amt" data-testid="active-balance">
          {active ? short(active.wei) : '—'}
        </span>
        <span className="balance-hero__sym">{activeCfg.nativeSymbol}</span>
        {active && usd(activeChainId, active.wei) !== undefined && (
          <span className="faint" style={{ display: 'block', marginTop: 2 }} data-testid="active-usd">
            ≈ {usd(activeChainId, active.wei)}
          </span>
        )}
        <span className="faint" style={{ display: 'block', marginTop: 2 }}>
          {activeCfg.name}
        </span>
      </div>

      {/* ── Tokens on the active chain (spec §6) ────────────────────────────────────────── */}
      {importing ? (
        /* The panel replaces the LIST only — header, account row, hero, Send/Receive and the tab
           bar all stay put, so the user never leaves Home and the network they are importing onto
           is still named two rows above the field. */
        <ImportTokenPanel
          rpc={providerFor(activeChainId)}
          storage={storage}
          chainId={activeChainId}
          chainName={activeCfg.name}
          existing={tokens.map((t) => t.token)}
          onAdded={(t) => {
            setImporting(false);
            setAdded(t.symbol);
            void load(() => true);
          }}
          onCancel={() => { setImporting(false); }}
        />
      ) : shown.length > 0 ? (
        <ul className="balances" data-testid="token-list" aria-label={`Tokens on ${activeCfg.name}`}>
          {shown.map((t) => {
            const priceId = tokenPriceIdFor(activeChainId, t.token.address);
            const price = priceId === undefined ? undefined : prices[priceId];
            const value =
              price === undefined ? undefined : usdFromUnits(BigInt(t.raw), t.token.decimals, price);
            return (
              <TokenRow
                key={t.token.address}
                entry={t}
                chainId={activeChainId}
                chainName={activeCfg.name}
                fiat={value}
                onRemove={t.userAdded ? onRemoveToken : undefined}
              />
            );
          })}
        </ul>
      ) : (
        <p className="faint" data-testid="token-empty">
          None of the curated tokens for {activeCfg.name} have a balance on this account.
        </p>
      )}

      {/* A removed row simply disappears, which is silent to a screen reader. */}
      <span className="sr-only" role="status" aria-live="polite">
        {removedSymbol === null ? '' : `${removedSymbol} removed from your list.`}
      </span>

      {/* Zero-balance toggle (spec §6.5). 🔒 Session state, never persisted — a new storage key
          would break webauthn.spec's exact at-rest key-set assertion, and a preference this cheap
          to re-set is not worth a storage contract. */}
      {(hiddenZeroCount > 0 || showZero) && (
        <button
          type="button"
          className="linkbtn"
          data-testid="zero-toggle"
          aria-pressed={!showZero}
          onClick={() => { setShowZero((v) => !v); }}
        >
          {showZero ? 'Hide zero balances' : `Show zero balances (${String(hiddenZeroCount)})`}
        </button>
      )}

      {/* 🔒 HIDDEN, not disabled, on read-only chains (spec §8.1). The custom-token store is typed
          ActiveChainId (56|97), so there is nowhere to write the entry — a disabled button would be
          a control that can never become available. The read-only banner carries the explanation.
          `activeChainId` is already narrowed to 56|97, so this is true today by construction; the
          guard stays so it remains correct if a read-only list ever becomes reachable. */}
      {!importing && (activeChainId === 56 || activeChainId === 97) && (
        <Button variant="secondary" data-testid="import-token" onClick={() => { setImporting(true); }}>
          + Import token
        </Button>
      )}

      {/* The list simply grows, which is silent to a screen reader. */}
      <span className="sr-only" role="status" aria-live="polite">
        {added === null ? '' : `${added} added to your token list.`}
      </span>

      {/* ── Other networks (spec §6.4) ──────────────────────────────────────────────────────
          The fix for "every chain stacked into one list": the ACTIVE chain's assets come first,
          the other chains' native balances are a labelled group beneath.
          🔒 Row structure and text are preserved exactly — `balance-{id}` with the chain name, the
          `Read-only` badge and the amount are asserted by balances.spec and network.spec. */}
      <span className="label netgroup">Other networks</span>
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
                  {usd(b.chainId, b.wei) !== undefined && (
                    <span className="faint" style={{ display: 'block' }} data-testid={`usd-${String(b.chainId)}`}>
                      ≈ {usd(b.chainId, b.wei)}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
      </ul>
    </div>
  );
}
