/**
 * DEV DEMO popup (task 1.2): exercises the real crypto path — Create wallet →
 * derive address → seal envelope → persist; Unlock → decrypt → same address; Lock.
 * 🔒 The passphrase lives ONLY in transient component state (never the store), and the
 * popup never sees key material — only the public address/descriptor. Real onboarding
 * UX (mnemonic display, backup quiz) is task 1.4.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { VaultClient } from './vault/client';
import { ChromeStorageAdapter } from './vault/storage';
import { useUiStore } from './state/store';

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const { workerRoundtrip, locked, address, notice } = useUiStore();
  const { setRoundtrip, setLocked, setAddress, setNotice } = useUiStore();
  const clientRef = useRef<VaultClient | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [hasVault, setHasVault] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const client = new VaultClient(new ChromeStorageAdapter());
    clientRef.current = client;
    const off = client.onAutoLock(() => {
      setLocked(true);
      setAddress(null);
    });
    void (async () => {
      try {
        await client.init();
        setRoundtrip((await client.ping()) ? 'ok' : 'fail');
        setLocked((await client.status()).locked);
        setHasVault(await client.hasVault());
      } catch {
        setRoundtrip('fail');
      }
    })();
    return () => {
      off();
      client.terminate();
      clientRef.current = null;
    };
  }, [setRoundtrip, setLocked, setAddress]);

  async function run(action: (client: VaultClient) => Promise<void>): Promise<void> {
    const client = clientRef.current;
    if (!client || busy) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await action(client);
    } catch {
      setNotice('operation failed (wrong passphrase?)');
    } finally {
      setPassphrase('');
      setBusy(false);
    }
  }

  const onCreate = (): Promise<void> =>
    run(async (client) => {
      setAddress((await client.generate(passphrase)).address);
      setLocked(false);
      setHasVault(true);
      setNotice('wallet created');
    });

  const onUnlock = (): Promise<void> =>
    run(async (client) => {
      setAddress((await client.unlock(passphrase)).address);
      setLocked(false);
      setNotice('unlocked');
    });

  const onLock = (): Promise<void> =>
    run(async (client) => {
      await client.lock();
      setAddress(null);
      setNotice('locked');
    });

  const roundtripText =
    workerRoundtrip === 'ok'
      ? 'worker round-trip OK'
      : workerRoundtrip === 'fail'
        ? 'worker round-trip FAILED'
        : 'contacting worker…';

  return (
    <main style={{ minWidth: 320, padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 18 }}>QNovaa — scaffold OK</h1>
      <p>v{version}</p>
      <p data-testid="roundtrip">{roundtripText}</p>
      <p>vault: {locked ? 'locked' : 'active'}</p>
      <input
        data-testid="passphrase"
        type="password"
        placeholder="passphrase"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', marginBottom: 8 }}
      />
      <div style={{ display: 'flex', gap: 8 }}>
        <button data-testid="create" type="button" disabled={busy || !passphrase} onClick={() => void onCreate()}>
          Create wallet
        </button>
        {hasVault && (
          <button type="button" disabled={busy || !passphrase} onClick={() => void onUnlock()}>
            Unlock
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => void onLock()}>
          Lock now
        </button>
      </div>
      {address && (
        <p data-testid="address" style={{ wordBreak: 'break-all', marginTop: 8 }}>
          {address}
        </p>
      )}
      {notice && <p style={{ color: '#666' }}>{notice}</p>}
    </main>
  );
}
