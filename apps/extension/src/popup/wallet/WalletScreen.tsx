/**
 * Unlocked wallet screen + the wipe path (phases.md 1.4.4).
 * Receive/send land in 1.5 — this shows the address and the destructive controls only.
 *
 * 🔒 The receive surface is gated on `backupVerified` (FR-1.2): a wallet whose phrase was
 * never written down must not be able to receive funds it cannot recover. With the 1.4.2.3
 * flow (persist only after the quiz) that flag is always true here — the gate is belt-and-
 * braces, and it stays because 1.5 depends on it.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { VaultClient } from '../vault/client';
import { Notice, S, Screen } from '../ui';

const CONFIRM_WORD = 'WIPE';

interface Props {
  readonly client: VaultClient;
  readonly address: string;
  readonly backupVerified: boolean;
  readonly onLock: () => void;
  readonly onWiped: () => void;
}

export function WalletScreen({
  client,
  address,
  backupVerified,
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
      await client.lock();
      onWiped();
    } catch {
      setNotice('could not wipe the wallet');
    } finally {
      setBusy(false);
    }
  }, [client, onWiped]);

  return (
    <Screen title="QNovaa" subtitle="unlocked">
      <p data-testid="lockstate" style={S.note}>
        vault: unlocked
      </p>
      <p data-testid="address" style={{ ...S.mono, fontSize: 13 }}>
        {address}
      </p>

      {backupVerified ? (
        <p data-testid="receive-state" style={{ ...S.note, color: '#0a7' }}>
          receive: unlocked (backup verified)
        </p>
      ) : (
        // 🔒 FR-1.2: no receive until the phrase is written down. No skip path.
        <p data-testid="receive-state" style={{ ...S.note, ...S.danger }}>
          receive: LOCKED — verify your backup first
        </p>
      )}

      <div style={{ ...S.row, marginTop: 12 }}>
        <button data-testid="lock" type="button" onClick={onLock} style={S.btn}>
          Lock now
        </button>
        {!confirming && (
          <button
            data-testid="wipe"
            type="button"
            onClick={() => setConfirming(true)}
            style={{ ...S.btn, ...S.danger }}
          >
            Wipe wallet
          </button>
        )}
      </div>

      {confirming && (
        // 🔒 Double confirmation + type-to-confirm (1.4.4). This is irreversible: without the
        // recovery phrase, wiping destroys the keys permanently.
        <div style={{ ...S.warn, marginTop: 12 }}>
          <p style={{ margin: '0 0 8px' }}>
            <strong>This erases the wallet from this device.</strong> Without your recovery phrase
            it cannot be restored — by you, or by us.
          </p>
          <p style={{ margin: '0 0 4px' }}>
            Type <strong>{CONFIRM_WORD}</strong> to confirm:
          </p>
          <input
            data-testid="wipe-confirm"
            type="text"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            style={S.input}
          />
          <div style={S.row}>
            <button
              data-testid="wipe-go"
              type="button"
              disabled={busy || typed !== CONFIRM_WORD}
              onClick={() => void onWipe()}
              style={{ ...S.btn, ...S.danger }}
            >
              {busy ? 'wiping…' : 'Erase everything'}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                setTyped('');
              }}
              style={S.btn}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <Notice text={notice} />
    </Screen>
  );
}
