/**
 * Vite + CRXJS build. manifest.json is the hand-audited single source of truth
 * (ADR-003) — CRXJS consumes it verbatim; permissions/CSP are never generated.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx, type ManifestV3Export } from '@crxjs/vite-plugin';
import manifest from './manifest.json';

export default defineConfig({
  // cast reason: TS widens JSON literals (manifest_version: number, not 3); the
  // file itself is the audited MV3 manifest — task 1.0
  plugins: [react(), crx({ manifest: manifest as ManifestV3Export })],
  build: {
    target: 'es2022',
    rollupOptions: {
      // onboarding.html is a full-tab page, not referenced from the manifest (it is opened by
      // the service worker on install via chrome.tabs.create — which needs NO permission).
      // CRXJS only auto-discovers manifest-referenced HTML, so it is declared as an extra entry.
      input: {
        onboarding: 'onboarding.html',
      },
    },
  },
});
