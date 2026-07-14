/**
 * Background service worker — router + non-secret app state ONLY.
 * 🔒 NEVER key material: this context must never receive, hold, or forward
 * seeds, keys, PRF outputs, or decrypted envelopes (rules.md Prime Directive 1,
 * architecture.md §2). Routing logic lands in task 1.1.3.
 */

chrome.runtime.onInstalled.addListener((details) => {
  // warn-level so the scaffold passes the no-console(log) lint gate
  console.warn(`[qnovaa] onInstalled: ${details.reason} — scaffold task 1.0`);
});
