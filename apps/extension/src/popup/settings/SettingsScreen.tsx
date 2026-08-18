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
import { appVersion, feedbackUrl } from '../../config/app';
import { Button, Field, Notice, Screen } from '../ui';
import { readHistorySettings, writeHistorySettings, type HistorySettings } from './history-settings';
import { readFiatSettings, writeFiatSettings, type FiatSettings } from './fiat-settings';
import { NetworkToggle } from './NetworkToggle';
import {
  readAdvancedSettings,
  shouldShowNetworkSelector,
  writeAdvancedSettings,
  type AdvancedSettings,
} from './advanced-settings';
import { type ActiveChainId } from './network';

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
  const [fiat, setFiat] = useState<FiatSettings>({ enabled: false });
  const [advanced, setAdvanced] = useState<AdvancedSettings>({ showTestNetworks: false });
  const [note, setNote] = useState<string | null>(null);
  // Task 1.8.3. Both are build-time facts, not state — read them where they are rendered.
  const version = appVersion();
  const feedback = feedbackUrl();

  useEffect(() => {
    void readHistorySettings(storage).then(setSettings);
    void readFiatSettings(storage).then(setFiat);
    void readAdvancedSettings(storage).then(setAdvanced);
  }, [storage]);

  const showSelector = shouldShowNetworkSelector(advanced, activeChainId);

  const saveAdvanced = async (next: AdvancedSettings): Promise<void> => {
    setAdvanced(next);
    await writeAdvancedSettings(storage, next);
    setNote(next.showTestNetworks ? 'Test networks shown.' : 'Test networks hidden.');
  };

  const saveFiat = async (next: FiatSettings): Promise<void> => {
    setFiat(next);
    await writeFiatSettings(storage, next);
    setNote(next.enabled ? 'USD values on.' : 'USD values off. No price requests are made.');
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
        Advanced
      </h2>

      {/*
        🔒 The opt-in itself (ADR-027). Turning this OFF while standing on testnet does not hide
        the selector — `shouldShowNetworkSelector` keeps it visible so nobody can strand themselves
        on worthless coins with no way back.
      */}
      <label className="kv" data-testid="advanced-testnets">
        <span>Show test networks</span>
        <input
          type="checkbox"
          checked={advanced.showTestNetworks}
          data-testid="advanced-testnets-toggle"
          onChange={(e) => void saveAdvanced({ showTestNetworks: e.target.checked })}
        />
      </label>

      <p className="faint" style={{ marginTop: 8 }}>
        Test networks use worthless coins, so they are a free place to practise sending before you
        risk real money. They are hidden unless you ask for them.
      </p>

      {showSelector && (
        <>
          <h2 className="label" style={{ marginBottom: 4, marginTop: 16 }}>
            Network
          </h2>

          <NetworkToggle
            storage={storage}
            activeChainId={activeChainId}
            onNetworkChange={onNetworkChange}
          />

          <p className="faint" style={{ marginTop: 8 }}>
            Balances on every chain are always visible on the wallet screen; the active chain is
            simply the one you can send from.
          </p>
        </>
      )}

      {/* ── Fiat display (1.6.3 / FR-3.3) ──────────────────────────────────────────────────
          🔒 OFF by default. The disclosure below is the consent moment — say plainly what turning
          it on costs, in the same voice as the incoming-transfers block. */}
      <h2 className="label" style={{ marginBottom: 4, marginTop: 20 }}>
        Show value in USD
      </h2>

      <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input
          type="checkbox"
          data-testid="fiat-toggle"
          checked={fiat.enabled}
          onChange={(e) => void saveFiat({ enabled: e.target.checked })}
        />
        <span>Show an approximate USD value under each balance</span>
      </label>

      <p className="faint" style={{ marginTop: 0 }}>
        Off by default, because asking for a price tells someone else you are looking at a wallet
        and which coins you hold. When on, QNovaa makes <strong>one</strong> request for the price
        of every supported coin — the same request whatever you own, so it says nothing about your
        balances. Testnet coins are never given a value: they are worthless by design.
      </p>

      <h2 className="label" style={{ marginBottom: 4, marginTop: 20 }}>
        Incoming transfers
      </h2>

      <p className="faint" style={{ marginTop: 0 }}>
        Your Activity list shows transfers you <em>received</em>, not just what you sent. Finding
        received transfers means asking a block explorer, so QNovaa does this for you through a
        private relay — no setup, no key needed.
      </p>

      <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input
          type="checkbox"
          data-testid="history-toggle"
          checked={settings.enabled}
          onChange={(e) => void save({ ...settings, enabled: e.target.checked })}
        />
        <span>Show incoming transfers</span>
      </label>

      {/* 🔒 The disclosure. Stated plainly — the default now phones home; say so, and offer the outs. */}
      <p className="faint" style={{ marginTop: 0 }}>
        When on, the wallet asks QNovaa's relay for transfers to your address. The relay keeps no
        logs, but it does see your address. Two ways to be more private: turn this off (then nothing
        is sent), or paste <strong>your own</strong> Etherscan key below — that routes lookups
        straight to Etherscan, never through QNovaa. Get a free key at{' '}
        <a className="link" href="https://etherscan.io/apis" target="_blank" rel="noreferrer">
          etherscan.io/apis ↗
        </a>
      </p>

      <Field
        label="Use your own Etherscan key (optional, more private)"
        id="etherscan-key"
        data-testid="history-key"
        // 🔒 password, not text: the popup is a small window that people open in public.
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder="Paste your key (optional)"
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

      {/* ── About + beta feedback (task 1.8.3) ──────────────────────────────────────────────
          🔒 A plain outbound link, never an embedded widget: this screen sits one navigation from
          an unlocked vault, and rules.md §1 bans third-party script on any such surface. The href
          is `feedback` verbatim — nothing about the wallet is appended to it, ever. */}
      <h2 className="label" style={{ marginBottom: 4, marginTop: 20 }}>
        About
      </h2>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span data-testid="app-version" className="faint mono">
          QNovaa v{version}
        </span>
        {feedback !== undefined && (
          <a
            className="link"
            data-testid="feedback-link"
            href={feedback}
            target="_blank"
            rel="noreferrer"
          >
            Send feedback ↗
          </a>
        )}
      </div>

      <p className="faint" style={{ marginTop: 0 }}>
        Pre-beta build. Quote that version in anything you report — it tells us exactly which build
        you were looking at. The link opens a normal web page and carries nothing with it: not your
        address, not your balances, not your history.
      </p>
    </Screen>
  );
}
