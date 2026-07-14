/** Popup entry — mounts the React app. UI only; zero secrets (architecture.md §2). */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// 🔒 Bundled, not fetched. No CDN stylesheet, no webfont — rules.md §1 bans third-party code on
// any surface that can hold an unlocked vault, and it keeps the CSP untouched.
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('popup.html is missing #root');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
