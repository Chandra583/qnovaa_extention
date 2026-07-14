/** Onboarding tab entry. UI only; zero secrets (architecture.md §2). */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Onboarding } from './Onboarding';
// 🔒 Bundled, not fetched — no CDN stylesheet, no webfont (rules.md §1).
import '../popup/styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('onboarding.html is missing #root');
}

createRoot(rootElement).render(
  <StrictMode>
    <Onboarding />
  </StrictMode>,
);
