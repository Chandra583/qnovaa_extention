/** Placeholder popup screen — the ONLY UI in task 1.0. Real screens start task 1.4. */
import type { ReactElement } from 'react';
import { useUiStore } from './state/store';

export function App(): ReactElement {
  const uiReady = useUiStore((state) => state.uiReady);
  const version = chrome.runtime.getManifest().version;

  return (
    <main style={{ minWidth: 320, padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 18 }}>QNovaa — scaffold OK</h1>
      <p>v{version}</p>
      {!uiReady && <p>loading…</p>}
    </main>
  );
}
