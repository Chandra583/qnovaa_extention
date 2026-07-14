/**
 * Background service worker — router + non-secret app state ONLY.
 * 🔒 NEVER key material: this context must never receive, hold, or forward seeds, keys, PRF
 * outputs, or decrypted envelopes (rules.md Prime Directive 1, architecture.md §2).
 *
 * Its one job today: open the full-tab onboarding page on install, the way MetaMask and Phantom
 * do. 🔒 `chrome.tabs.create` requires NO permission — the manifest stays `["storage"]`, exactly
 * as rules.md §1 demands. The SW opens a tab; it never sees what happens inside it.
 */

const ONBOARDING_PAGE = 'onboarding.html';

chrome.runtime.onInstalled.addListener((details) => {
  // Fresh install only. An update must not hijack the user's tab, and must never look like it is
  // asking them to re-onboard a wallet they already have.
  if (details.reason !== 'install') {
    return;
  }
  void chrome.tabs.create({ url: chrome.runtime.getURL(ONBOARDING_PAGE) });
});
