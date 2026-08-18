/**
 * Unlocked wallet screen + the wipe path (phases.md 1.4.4).
 * Receive/send land in 1.5 — this shows the address and the destructive controls only.
 *
 * 🔒 The receive surface is gated on `backupVerified` (FR-1.2): a wallet whose phrase was never
 * written down must not be able to receive funds it cannot recover. With the 1.4.2.3 flow (persist
 * only after the quiz) the flag is always true here — the gate is belt-and-braces, and it stays
 * because 1.5 depends on it.
 */
import { useCallback, useState, type KeyboardEvent, type ReactElement } from 'react';
import { chainConfig } from '../../config/chains';
import type { StorageAdapter } from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import { BalancesPanel } from './BalancesPanel';
import { TabBar } from './TabBar';
import { clearHistorySettings } from '../settings/history-settings';
import { clearLedger } from '../tx/ledger';
import { clearPrices } from '../tx/prices';
import { clearFiatSettings } from '../settings/fiat-settings';
import { clearNetwork, type ActiveChainId } from '../settings/network';
import { clearTokens } from '../settings/tokens';
import { Alert, Badge, Button, Field, Notice, Screen } from '../ui';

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
  const [copied, setCopied] = useState(false);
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

  /** Middle truncation: first 6 characters including `0x`, then the last 4. */
  const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

  const copyAddress = useCallback(async (): Promise<void> => {
    // 🔒 The FULL address, always — a truncated one pasted as a recipient loses funds. An address
    // is public, which is the exact opposite of the mnemonic, whose clipboard ban stands.
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => { setCopied(false); }, 1500);
  }, [address]);

  const chain = chainConfig(activeChainId);

  return (
    <Screen
      meta={
        /* 🔒 The pill NAMES the chain; it does not switch it. Tapping navigates to Settings.
           Tone is `warn` on testnet and neutral on mainnet, because the whole ADR-027 failure was
           that a user could not tell which network they were standing on — and a balance of `0.0`
           looks identical on both. */
        <Badge
          tone={activeChainId === 97 ? 'warn' : 'neutral'}
          data-testid="goto-settings"
          role="button"
          tabIndex={0}
          aria-label={`Network: ${chain.name}. Opens settings.`}
          onClick={onSettings}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSettings();
            }
          }}
        >
          {chain.name}
        </Badge>
      }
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
        {/* ── Account (spec §4.2) ─────────────────────────────────────────────────────────────
            🔒 THE TRUNCATION HAS AN E2E CONTRACT. `data-testid="address"` is read as TEXT by
            e2e/helpers.ts and asserted equal to the full 42 characters by four webauthn.spec cases
            and three onboarding.spec cases. So the VISIBLE truncated form carries `address-short`
            and the FULL address stays in the DOM under `address` as `.sr-only`.

            `.sr-only` uses the clip technique, never `display:none`, for two independent reasons: a
            screen-reader user needs the whole address (reading "0xAb12 ellipsis 4c9F" aloud is
            useless), and helpers.ts calls `.waitFor()`, which defaults to `state:'visible'` and
            would time out on a display-none node. A 1×1 clipped element has a bounding box. */}
        <div className="acct">
          <span className="label">Account 1</span>
          <div className="acct__addr">
            <span data-testid="address-short" className="mono">
              {short(address)}
            </span>
            <span data-testid="address" className="sr-only">
              {address}
            </span>
            <button
              type="button"
              className="linkbtn"
              data-testid="copy-address"
              aria-label="Copy full address"
              onClick={() => void copyAddress()}
            >
              {copied ? 'Copied ✓' : '⧉'}
            </button>
          </div>
          {/* Polite live region — the label swap alone is invisible to a screen reader. */}
          <span className="sr-only" role="status" aria-live="polite">
            {copied ? 'Address copied' : ''}
          </span>
        </div>

        {/* task 1.6: balances — active chain prominent + read-only ETH/Polygon */}
        <BalancesPanel storage={storage} address={address} activeChainId={activeChainId} />

        {/* 🔒 Receive is only reachable when the wallet is backed up (FR-1.2). With the
            persist-after-quiz flow it always is here — belt-and-braces, and it stays because the
            gate is the contract. */}
        {backupVerified ? (
          <div className="row">
            <Button data-testid="goto-send" onClick={onSend}>
              Send
            </Button>
            <Button data-testid="goto-receive" variant="secondary" onClick={onReceive}>
              Receive
            </Button>
          </div>
        ) : (
          <Alert tone="danger">
            Write down your recovery phrase before you send or receive. Without it, nothing on this
            device can be restored — by you, or by us.
          </Alert>
        )}

        {/* 🔒 The network selector is GONE from this screen (1.10.1, ADR-027) and the pill in the
            header does not bring it back: it NAMES the chain and navigates to Settings. It carries
            `goto-settings`, which is why no standalone Settings button remains here.
            network.spec.ts asserts `network-active`, `network-mainnet` and `network-confirm` are
            all absent from this screen — that assertion is the ADR-027 guarantee in executable
            form, and the pill must never render any of them. */}
        <TabBar
          current="tokens"
          backupVerified={backupVerified}
          onTokens={() => undefined}
          onActivity={onActivity}
          onPqLab={onPqLab}
        />

        <Button variant="secondary" data-testid="lock" onClick={onLock}>
          Lock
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
