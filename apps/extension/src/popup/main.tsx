/** Popup entry — mounts the React app. UI only; zero secrets (architecture.md §2). */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorReporter } from '../telemetry/report';
// 🔒 Bundled, not fetched. No CDN stylesheet, no webfont — rules.md §1 bans third-party code on
// any surface that can hold an unlocked vault, and it keeps the CSP untouched.
import './styles.css';

// 🔒 Task 1.8.2. THE POPUP IS THE ONLY CONTEXT THAT REPORTS. The crypto worker is deliberately not
// wired — it holds the mnemonic, seed, KEK, and private keys, so its uncaught errors are the ones
// most likely to embed them (rules.md §0.1). No-ops entirely unless VITE_SENTRY_DSN is configured.
installErrorReporter();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('popup.html is missing #root');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
