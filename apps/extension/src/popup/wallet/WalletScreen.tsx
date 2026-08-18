/**
 * Unlocked wallet screen + the wipe path (phases.md 1.4.4).
 * Receive/send land in 1.5 — this shows the address and the destructive controls only.
 *
 * 🔒 The receive surface is gated on `backupVerified` (FR-1.2): a wallet whose phrase was never
 * written down must not be able to receive funds it cannot recover. With the 1.4.2.3 flow (persist
 * only after the quiz) the flag is always true here — the gate is belt-and-braces, and it stays
 * because 1.5 depends on it.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { StorageAdapter } from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import { BalancesPanel } from './BalancesPanel';
import { clearHistorySettings } from '../settings/history-settings';
import { clearLedger } from '../tx/ledger';
import { clearPrices } from '../tx/prices';
import { clearFiatSettings } from '../settings/fiat-settings';
import { clearNetwork, type ActiveChainId } from '../settings/network';
import { clearTokens } from '../settings/tokens';
import { Alert, Badge, Button, Card, Field, Notice, Screen } from '../ui';

const CONFIRM_WORD = 'WIPE';

interface Props {
  readonly client: VaultClient;
  readonly storage: StorageAdapter;
  readonly address: string;
  readonly backupVerified: boolean;
  readonly activeChainId: ActiveChainId;
  readonly onReceive: () => void;
  readonly onSend: () => void;
  readonly onActivity: () => void;
  readonly onSettings: () => void;
  /** Opens the PQ Lab demonstration (ADR-022). */
  readonly onPqLab: () => void;
  readonly onLock: () => void;
  readonly onWiped: () => void;
}

export function WalletScreen({
  client,
  storage,
  address,
  backupVerified,
  activeChainId,
  onReceive,
  onSend,
  onActivity,
  onSettings,
  onPqLab,
  onLock,
  onWiped,
}: Props): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const onWipe = useCallback(async (): Promise<void> => {
    setBusy(true);
    try {
      await client.wipe();
      // 🔒 A wiped device must not keep a token that links to the user's named Etherscan account
      // (SECURITY.md A7/A8). The vault is gone; this residue must go with it.
      await clearHistorySettings(storage);
      // 🔒 …and it must come back on TESTNET, like a fresh install. A wiped device silently still
      // pointing at mainnet is exactly the kind of surprise that costs someone real money.
      await clearNetwork(storage);
      // 🔒 …and it must not keep the previous holder's token chips — public data, but their footprint.
      await clearTokens(storage);
      // 🔒 …and least of all their SEND HISTORY. The ledger holds hashes, counterparties, amounts,
      // and timestamps — a sharper picture of the previous holder than the token chips above, and
      // it survived a wipe until this line existed. It is also what made a freshly created wallet
      // show the old account's transactions as its own.
      await clearLedger(storage);
      // 🔒 …and every phone-home switch comes back OFF, like a fresh install (1.6.3 / FR-3.3).
      await clearFiatSettings(storage);
      await clearPrices(storage);
      await client.lock();
      onWiped();
    } catch {
      setNotice('Could not wipe the wallet.');
    } finally {
      setBusy(false);
    }
  }, [client, storage, onWiped]);

  return (
    <Screen
      footer={
        <div className="row">
          <Badge data-testid="lockstate" tone="ok">
            Unlocked
          </Badge>
          {backupVerified ? (
            <Badge data-testid="receive-state" tone="ok">
              Backed up
            </Badge>
          ) : (
            // 🔒 FR-1.2: no receive until the phrase is written down. No skip path.
            <Badge data-testid="receive-state" tone="danger">
              Backup required
            </Badge>
          )}
        </div>
      }
    >
      <div className="stack">
        {/* task 1.6: balances — active chain prominent + read-only ETH/Polygon */}
        <BalancesPanel storage={storage} address={address} activeChainId={activeChainId} />

        {/*
          🔒 THE NETWORK SELECTOR IS GONE FROM THIS SCREEN (1.10.1, ADR-027). It now lives in
          Settings › Advanced, shown only when the user has opted into test networks — or when they
          are already standing on testnet, so nobody is ever stranded there.

          Why it was removed rather than restyled: a one-tap Testnet/Mainnet pair on the main wallet
          screen makes "which network am I on?" a question the user has to keep answering, and the
          consequence of getting it wrong is invisible (a balance of 0.0 looks the same as an empty
          real wallet). The active chain is still always named — `BalancesPanel` marks it and the
          send preview carries a chain badge — it is just no longer one careless tap away.
        */}
        <div>
          <span className="label">Account 1</span>
          <Card>
            <p data-testid="address" className="address">
              {address}
            </p>
          </Card>
        </div>

        {/* 🔒 Receive is only reachable when the wallet is backed up (FR-1.2). With the
            persist-after-quiz flow it always is here — belt-and-braces, and it stays because the
            gate is the contract. */}
        {backupVerified && (
          <div className="row">
            <Button data-testid="goto-send" onClick={onSend}>
              Send
            </Button>
            <Button data-testid="goto-receive" variant="secondary" onClick={onReceive}>
              Receive
            </Button>
          </div>
        )}
        {backupVerified && (
          <Button variant="secondary" data-testid="goto-activity" onClick={onActivity}>
            Activity
          </Button>
        )}
        {/* 🔒 PQ Lab (ADR-022) — a DEMONSTRATION, deliberately not grouped with Send/Receive.
            Backup-gated like Activity: it derives from the seed, so it waits for the same
            contract. The screen itself carries the "not an account" alert. */}
        {backupVerified && (
          <Button variant="secondary" data-testid="goto-pqlab" onClick={onPqLab}>
            PQ Lab
          </Button>
        )}
        <Button variant="secondary" data-testid="goto-settings" onClick={onSettings}>
          Settings
        </Button>
        <Button variant="secondary" data-testid="lock" onClick={onLock}>
          Lock now
        </Button>
      </div>

      <div style={{ marginTop: 22 }}>
        {!confirming ? (
          // 🔒 Destructive actions must not look like ordinary ones. Demoted to a ghost link
          // until the user asks for it, then given full danger weight below.
          <Button variant="ghost" data-testid="wipe" onClick={() => setConfirming(true)}>
            Wipe wallet
          </Button>
        ) : (
          <div className="stack">
            <Alert tone="danger">
              <strong>This erases the wallet from this device.</strong> Without your recovery phrase
              it cannot be restored — by you, or by us.
            </Alert>
            <Field
              data-testid="wipe-confirm"
              id="wipe-confirm"
              label={`Type ${CONFIRM_WORD} to confirm`}
              type="text"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button
              variant="danger"
              data-testid="wipe-go"
              disabled={busy || typed !== CONFIRM_WORD}
              onClick={() => void onWipe()}
            >
              {busy ? 'Erasing…' : 'Erase everything'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirming(false);
                setTyped('');
              }}
            >
              Cancel
            </Button>
          </div>
        )}
        <Notice text={notice} tone="danger" />
      </div>
    </Screen>
  );
}
