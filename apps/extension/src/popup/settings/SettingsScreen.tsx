/**
 * Settings (tasks 1.5.7.4 + 1.8.5.2). Two things, and both of them are consent moments.
 *
 * 🔒 THE COPY HERE IS PART OF THE SECURITY DESIGN, not decoration. These are the moments the user
 * decides to tell a third party their address (A7), and to point the wallet at REAL money (A9).
 * The disclosure belongs HERE — at the point of consent — not only in SECURITY.md, which nobody
 * reads. If you shorten this text, you are changing what the user agreed to. Do not "tidy" it.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { StorageAdapter } from '@qnovaa/core';
import { Alert, Badge, Button, Field, Notice, Screen } from '../ui';
import { readHistorySettings, writeHistorySettings, type HistorySettings } from './history-settings';
import { writeNetwork, type ActiveChainId } from './network';

interface Props {
  readonly storage: StorageAdapter;
  readonly activeChainId: ActiveChainId;
  readonly onNetworkChange: (chainId: ActiveChainId) => void;
  readonly onBack: () => void;
}

export function SettingsScreen({
  storage,
  activeChainId,
  onNetworkChange,
  onBack,
}: Props): ReactElement {
  const [settings, setSettings] = useState<HistorySettings>({ enabled: false, apiKey: '' });
  const [note, setNote] = useState<string | null>(null);
  /** Mainnet is pending confirmation. 🔒 Nothing is written until the user confirms. */
  const [confirmingMainnet, setConfirmingMainnet] = useState(false);

  useEffect(() => {
    void readHistorySettings(storage).then(setSettings);
  }, [storage]);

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
    setNote('Now on BNB Smart Chain Testnet.');
  };

  const confirmMainnet = async (): Promise<void> => {
    await writeNetwork(storage, 56);
    onNetworkChange(56);
    setConfirmingMainnet(false);
    setNote('Now on BNB Smart Chain — real funds.');
  };

  const save = async (next: HistorySettings): Promise<void> => {
    setSettings(next);
    await writeHistorySettings(storage, next);
    setNote('Saved.');
  };

  const remove = async (): Promise<void> => {
    await save({ enabled: false, apiKey: '' });
    setNote('Key removed. Nothing is sent to Etherscan.');
  };

  return (
    <Screen
      title="Settings"
      subtitle="Nothing here is on by default."
      footer={
        <Button variant="ghost" data-testid="settings-back" onClick={onBack}>
          Back
        </Button>
      }
    >
      <h2 className="label" style={{ marginBottom: 4 }}>
        Network
      </h2>

      <div className="stack" data-testid="network-section">
        <div className="kv">
          <span>Active</span>
          <Badge
            tone={activeChainId === 56 ? 'warn' : 'neutral'}
            data-testid="network-active"
          >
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
            <Alert tone="danger">
              <strong>Mainnet moves real money.</strong> Transactions cannot be undone, and mistakes
              cost real funds. This build is <strong>pre-beta and has not been red-teamed yet</strong>
              {' '}— its manual security review is still outstanding. Only continue if you accept that.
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

        <p className="faint" style={{ marginTop: 0 }}>
          Testnet is the default and uses worthless test coins — it is where you should try things.
          Balances on every chain are always visible on the wallet screen; the active chain is
          simply the one you can send from.
        </p>
      </div>

      <h2 className="label" style={{ marginBottom: 4, marginTop: 20 }}>
        Incoming transfers
      </h2>

      <p className="faint" style={{ marginTop: 0 }}>
        Your Activity list shows only what you sent from this device. Money you <em>receive</em>{' '}
        moves your balance but has no row, because finding it means asking a block explorer.
      </p>

      <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input
          type="checkbox"
          data-testid="history-toggle"
          checked={settings.enabled}
          onChange={(e) => void save({ ...settings, enabled: e.target.checked })}
        />
        <span>Show incoming transfers (uses Etherscan)</span>
      </label>

      {/* 🔒 The disclosure. Stated plainly, at the moment of consent — see the file header. */}
      <p className="faint" style={{ marginTop: 0 }}>
        This uses <strong>your own</strong> Etherscan API key — QNovaa ships none and sends nothing
        by default. Turning this on tells Etherscan your address, and because the key is tied to
        your Etherscan account, it links those lookups to <strong>you</strong>, not just to an
        anonymous IP. That is why it is off unless you choose otherwise. Get a free key at{' '}
        <a className="link" href="https://etherscan.io/apis" target="_blank" rel="noreferrer">
          etherscan.io/apis ↗
        </a>
      </p>

      <Field
        label="Etherscan API key"
        id="etherscan-key"
        data-testid="history-key"
        // 🔒 password, not text: the popup is a small window that people open in public.
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder="Paste your key"
        value={settings.apiKey}
        onChange={(e) => {
          setSettings({ ...settings, apiKey: e.target.value.trim() });
          setNote(null);
        }}
      />

      <Button data-testid="history-save" onClick={() => void save(settings)}>
        Save
      </Button>
      {settings.apiKey !== '' && (
        <Button variant="ghost" data-testid="history-remove" onClick={() => void remove()}>
          Remove key
        </Button>
      )}

      <Notice text={note} tone="ok" />
    </Screen>
  );
}
