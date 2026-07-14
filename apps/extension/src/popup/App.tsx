/**
 * Placeholder popup screen (task 1.1 demo): spawns the crypto worker via
 * VaultClient, runs a typed PING/PONG round-trip, shows lock state, and offers
 * an explicit Lock. UI only; zero secrets (architecture.md §2). Real onboarding
 * screens begin task 1.4.
 */
import { useEffect, useRef, type ReactElement } from 'react';
import { VaultClient } from './vault/client';
import { useUiStore } from './state/store';

/** Manual-test affordance: `popup.html?idleLockMs=2000` shortens the auto-lock. */
function readIdleOverride(): number | undefined {
  const raw = new URLSearchParams(window.location.search).get('idleLockMs');
  if (raw === null) {
    return undefined;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const roundtrip = useUiStore((s) => s.workerRoundtrip);
  const locked = useUiStore((s) => s.locked);
  const setRoundtrip = useUiStore((s) => s.setRoundtrip);
  const setLocked = useUiStore((s) => s.setLocked);
  const clientRef = useRef<VaultClient | null>(null);

  useEffect(() => {
    const client = new VaultClient();
    clientRef.current = client;
    const idleLockMs = readIdleOverride();
    const off = client.onAutoLock(() => setLocked(true));
    void (async () => {
      try {
        await client.init(idleLockMs !== undefined ? { idleLockMs } : undefined);
        setRoundtrip((await client.ping()) ? 'ok' : 'fail');
        setLocked((await client.status()).locked);
      } catch {
        setRoundtrip('fail');
      }
    })();
    return () => {
      off();
      client.terminate();
      clientRef.current = null;
    };
  }, [setRoundtrip, setLocked]);

  async function onLock(): Promise<void> {
    const client = clientRef.current;
    if (!client) {
      return;
    }
    await client.lock();
    setLocked((await client.status()).locked);
  }

  const roundtripText =
    roundtrip === 'ok'
      ? 'worker round-trip OK'
      : roundtrip === 'fail'
        ? 'worker round-trip FAILED'
        : 'contacting worker…';

  return (
    <main style={{ minWidth: 320, padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 18 }}>QNovaa — scaffold OK</h1>
      <p>v{version}</p>
      <p data-testid="roundtrip">{roundtripText}</p>
      <p>vault: {locked ? 'locked' : 'active'}</p>
      <button type="button" onClick={() => void onLock()}>
        Lock now
      </button>
    </main>
  );
}
