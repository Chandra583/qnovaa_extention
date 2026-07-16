/**
 * Settings (task 1.5.7.4). Today it holds exactly one thing: incoming transfer history.
 *
 * 🔒 THE COPY HERE IS PART OF THE SECURITY DESIGN, not decoration. This is the moment the user
 * decides to tell a third party their address, so the disclosure belongs HERE — at the point of
 * consent — and not only in SECURITY.md, which nobody reads. If you shorten this text, you are
 * changing what the user agreed to (A7). Do not "tidy" it.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { StorageAdapter } from '@qnovaa/core';
import { Button, Field, Notice, Screen } from '../ui';
import { readHistorySettings, writeHistorySettings, type HistorySettings } from './history-settings';

interface Props {
  readonly storage: StorageAdapter;
  readonly onBack: () => void;
}

export function SettingsScreen({ storage, onBack }: Props): ReactElement {
  const [settings, setSettings] = useState<HistorySettings>({ enabled: false, apiKey: '' });
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void readHistorySettings(storage).then(setSettings);
  }, [storage]);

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
