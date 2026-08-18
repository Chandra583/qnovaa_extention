/**
 * Network selector (Testnet ⇄ Mainnet), shared by Settings and the wallet screen.
 *
 * 🔒 THE MAINNET CONFIRMATION LIVES HERE, ONCE. This is the ADR-019 consent moment (rules.md:
 * "mainnet is an explicit user opt-in, never a one-tap default"). It is a single implementation so a
 * second entry point cannot drift and lose the guard. Do NOT add a path that reaches `writeNetwork(56)`
 * without going through `confirmMainnet`, and do NOT soften the Alert copy — it is what the user agreed
 * to before pointing the wallet at real money.
 *
 * Leaving mainnet is never the risky direction, so switching TO testnet takes effect immediately.
 */
import { useState, type ReactElement } from 'react';
import type { StorageAdapter } from '@qnovaa/core';
import { Alert, Badge, Button } from '../ui';
import { writeNetwork, type ActiveChainId } from './network';

interface Props {
  readonly storage: StorageAdapter;
  readonly activeChainId: ActiveChainId;
  readonly onNetworkChange: (chainId: ActiveChainId) => void;
}

export function NetworkToggle({ storage, activeChainId, onNetworkChange }: Props): ReactElement {
  /** Mainnet is pending confirmation. 🔒 Nothing is written until the user confirms. */
  const [confirmingMainnet, setConfirmingMainnet] = useState(false);

  const selectNetwork = async (chainId: ActiveChainId): Promise<void> => {
    // 🔒 Leaving mainnet is never the risky direction — it takes effect immediately, no confirm.
    // Arriving at mainnet does, so it routes through the confirm panel below instead.
    if (chainId === 56) {
      setConfirmingMainnet(true);
      return;
    }
    setConfirmingMainnet(false);
    await writeNetwork(storage, 97);
    onNetworkChange(97);
  };

  const confirmMainnet = async (): Promise<void> => {
    await writeNetwork(storage, 56);
    onNetworkChange(56);
    setConfirmingMainnet(false);
  };

  return (
    <div className="stack" data-testid="network-section">
      <div className="kv">
        <span>Active</span>
        <Badge tone={activeChainId === 56 ? 'warn' : 'neutral'} data-testid="network-active">
          {activeChainId === 56 ? 'BNB Smart Chain' : 'BNB Smart Chain Testnet'}
        </Badge>
      </div>

      <div className="row">
        <Button
          variant={activeChainId === 97 ? 'primary' : 'secondary'}
          data-testid="network-testnet"
          onClick={() => void selectNetwork(97)}
        >
          Testnet
        </Button>
        <Button
          variant={activeChainId === 56 ? 'primary' : 'secondary'}
          data-testid="network-mainnet"
          onClick={() => void selectNetwork(56)}
        >
          Mainnet
        </Button>
      </div>

      {/*
        🔒 THE CONSENT MOMENT (A9). This is the only accepted risk in the register whose downside
        is the user's money rather than their privacy, so it is stated here, plainly, before the
        switch happens — not buried in a doc. Do not soften this copy.
      */}
      {confirmingMainnet && (
        <div className="stack" data-testid="network-confirm">
          {/*
            ⚠️ CORRECTED 1.10.1. This said "has not been red-teamed yet — its manual security review
            is still outstanding". That stopped being true on 2026-08-04 when the founder red-team
            hour was run and recorded (SECURITY.md §5b), and a false warning is not a safe one: it
            trains users to discount the parts that ARE true. What remains outstanding is the
            INDEPENDENT THIRD-PARTY review, which is the honest and still-serious caveat.
          */}
          <Alert tone="danger">
            <strong>Mainnet moves real money.</strong> Transactions cannot be undone, and mistakes
            cost real funds. This wallet is early and its{' '}
            <strong>independent third-party security review has not happened yet</strong> — only
            continue if you accept that, and do not hold more than you would be comfortable losing.
          </Alert>
          <Button data-testid="network-confirm-go" onClick={() => void confirmMainnet()}>
            I understand — switch to mainnet
          </Button>
          <Button
            variant="ghost"
            data-testid="network-confirm-cancel"
            onClick={() => setConfirmingMainnet(false)}
          >
            Stay on testnet
          </Button>
        </div>
      )}
    </div>
  );
}
