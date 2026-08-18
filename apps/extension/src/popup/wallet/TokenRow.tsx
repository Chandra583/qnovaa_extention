/**
 * One token row on Home (spec §6.3).
 *
 * Its own component because a row carries five conditional sub-states — artwork, the unverified
 * badge, the duplicate-symbol warning, the remove affordance and its confirmation — which would
 * otherwise inline roughly sixty lines into `BalancesPanel` per row.
 */
import { useState, type ReactElement } from 'react';
import { findSymbolCollision, formatAmount } from '@qnovaa/core';
import type { ActiveChainId } from '../settings/network';
import type { TokenBalance } from '../tx/token-balances';
import { Badge, Button } from '../ui';
import { TokenMark } from './TokenMark';

interface TokenRowProps {
  readonly entry: TokenBalance;
  readonly chainId: ActiveChainId;
  readonly chainName: string;
  /** Rendered only when fiat display is on; undefined otherwise (fiat is OFF by default). */
  readonly fiat?: string | undefined;
  /** Present only for user-added tokens — curated entries are not something the user added. */
  readonly onRemove?: ((address: string) => void) | undefined;
}

export function TokenRow({
  entry,
  chainId,
  chainName,
  fiat,
  onRemove,
}: TokenRowProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const { token, raw, userAdded } = entry;

  // 🔒 The token's OWN decimals, never a shared constant. USDT is 18 on BSC and 6 on Ethereum and
  // Polygon; assuming 18 for a 6-decimal token overstates a balance a trillionfold.
  const amount = formatAmount(BigInt(raw), token.decimals);

  // 🔒 The persisted echo of the import-time warning. A spoof token already sitting in the list
  // must keep saying so, not only at the moment it was added.
  const impersonated = findSymbolCollision(chainId, token);

  if (confirming) {
    return (
      <li className="token token--confirm" data-testid={`token-${token.address.toLowerCase()}`}>
        <span className="token__id">Remove {token.symbol}?</span>
        <span className="row">
          <Button
            variant="danger"
            auto
            data-testid={`token-remove-go-${token.address.toLowerCase()}`}
            onClick={() => {
              onRemove?.(token.address);
            }}
          >
            Remove
          </Button>
          <Button variant="ghost" auto onClick={() => { setConfirming(false); }}>
            Cancel
          </Button>
        </span>
      </li>
    );
  }

  return (
    <li
      className={`token${impersonated !== null ? ' token--warn' : ''}`}
      data-testid={`token-${token.address.toLowerCase()}`}
    >
      <TokenMark address={token.address} />

      <span className="token__id">
        <span className="token__sym">{token.symbol}</span>
        <span className="token__name">
          {/* 🔒 `name` is mandatory, not decorative. Polygon curates two contracts that both report
              USDC — native and bridged — so a row labelled by symbol alone is ambiguous on the one
              chain where ambiguity is the attack. `name` is what separates them.
              🔒 Both symbol and name are attacker-chosen text. React escapes them on render, and
              neither is ever used as a lookup key for artwork, price, or anything else. */}
          {token.name}
          {userAdded && (
            <Badge tone="warn" data-testid={`token-unverified-${token.address.toLowerCase()}`}>
              Unverified
            </Badge>
          )}
          {impersonated !== null && (
            <Badge tone="danger" data-testid={`token-dup-${token.address.toLowerCase()}`}>
              Duplicate symbol
            </Badge>
          )}
        </span>
      </span>

      <span className="token__amt">
        {/* Truncated to four fraction digits and never rounded up — showing more than a user has is
            a lie the UI must not tell. The exact value stays recoverable in `title` and for a
            screen reader. */}
        <span className="mono" title={`${amount} ${token.symbol}`}>
          {amount}
        </span>
        <span className="sr-only">
          {amount} {token.symbol}
        </span>
        {fiat !== undefined && (
          <span className="faint" data-testid={`token-usd-${token.address.toLowerCase()}`}>
            ≈ {fiat}
          </span>
        )}
      </span>

      {onRemove !== undefined && (
        <button
          type="button"
          className="token__x"
          data-testid={`token-remove-${token.address.toLowerCase()}`}
          aria-label={`Remove ${token.symbol} from your token list`}
          onClick={() => { setConfirming(true); }}
        >
          ✕
        </button>
      )}

      {impersonated !== null && (
        <p className="token__warn">
          {token.symbol} is also the symbol of a curated contract on {chainName}. These are
          different contracts. Check the address before you send anything.
        </p>
      )}
    </li>
  );
}
