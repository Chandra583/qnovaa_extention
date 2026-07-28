/**
 * Minimal Sentry error reporter (phases.md 1.8.2).
 *
 * 🔒 NO SDK, BY DECISION. `@sentry/browser` installs global handlers, breadcrumbs, and session
 * tracking that capture by DEFAULT — which would make compliance a matter of correctly switching
 * features off, on a surface that can hold an unlocked vault (rules.md §1). This module builds the
 * payload as a literal instead: the wire format can only contain fields written here, so "errors
 * only, no session replay" is a property of the code rather than a configuration promise.
 *
 * 🔒 THE CRYPTO WORKER HAS NO REPORTING PATH. `installErrorReporter()` is called from the popup
 * entry and nowhere else. The worker is the one context holding mnemonics, seeds, KEKs, and
 * private keys, and its uncaught errors are precisely the ones most likely to embed them — so it
 * reports nothing, and that is not an oversight to be "fixed" later.
 *
 * 🔒 What is sent: exception type, scrubbed message, scrubbed stack, release version. What is NOT:
 * user identity, address, chainId, balances, storage contents, breadcrumbs, request payloads.
 * No `setUser`, no tags derived from wallet state.
 *
 * 🔒 Main-thread only (ADR-014). No manifest or CSP change: `script-src`/`object-src` do not gate
 * `fetch`, so the shipped CSP is untouched (rules.md §1 bans relaxing it).
 */
import { appVersion } from '../config/app';
import { scrubError } from './scrub';

interface Dsn {
  readonly ingestUrl: string;
  readonly publicKey: string;
}

/**
 * Parses a Sentry DSN (`https://<publicKey>@<host>/<projectId>`) into an ingest target.
 *
 * Returns `undefined` for anything malformed or non-https rather than throwing: a broken DSN must
 * degrade to "no reporting", never to a crash in the popup's entry path. An error reporter that can
 * itself break the wallet is worse than no error reporter.
 */
export function parseDsn(raw: string | undefined): Dsn | undefined {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed === '') {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  // 🔒 https only — a plaintext DSN would ship crash reports over the wire in the clear.
  if (url.protocol !== 'https:' || url.username === '') {
    return undefined;
  }
  const projectId = url.pathname.replace(/^\//, '');
  if (projectId === '' || projectId.includes('/')) {
    return undefined;
  }
  return {
    ingestUrl: `${url.origin}/api/${projectId}/envelope/`,
    publicKey: url.username,
  };
}

/** 32 hex characters, as Sentry's envelope header requires. 🔒 `crypto.getRandomValues` — never `Math.random` (rules.md §1). */
function eventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Builds the Sentry envelope body for one error.
 *
 * Exported for tests: the assertion that matters in `report.test.ts` is that a payload built from
 * an error stuffed with an address, a tx hash, and a raw seed contains none of them.
 */
export function buildEnvelope(err: unknown, release: string, sentAt: string): string {
  const { type, value, stack } = scrubError(err);
  const id = eventId();
  const header = JSON.stringify({ event_id: id, sent_at: sentAt });
  const itemHeader = JSON.stringify({ type: 'event' });
  const event = JSON.stringify({
    event_id: id,
    timestamp: sentAt,
    platform: 'javascript',
    level: 'error',
    release,
    // 🔒 An explicit, closed set of fields. Adding anything derived from wallet state here is the
    // change that turns a crash reporter into the analytics rules.md §1 forbids.
    exception: { values: [{ type, value }] },
    extra: { stack },
  });
  return `${header}\n${itemHeader}\n${event}\n`;
}

/**
 * Ships one error. Silent on every failure path — a reporter that surfaces its own network errors
 * to a user staring at a wallet has made a bad moment worse.
 */
async function send(dsn: Dsn, err: unknown): Promise<void> {
  try {
    await fetch(dsn.ingestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=qnovaa/${appVersion()}`,
      },
      body: buildEnvelope(err, appVersion(), new Date().toISOString()),
    });
  } catch {
    // Offline, blocked, or DSN rejected. Nothing to do and nothing to say.
  }
}

/**
 * Installs uncaught-error and unhandled-rejection handlers for the popup.
 *
 * No-ops when `VITE_SENTRY_DSN` is unset, which is the default and the state every local build and
 * the test suite runs in. Returns whether reporting is active, so the caller can assert on it.
 */
export function installErrorReporter(): boolean {
  const dsn = parseDsn(import.meta.env.VITE_SENTRY_DSN);
  if (dsn === undefined) {
    return false;
  }
  window.addEventListener('error', (e: ErrorEvent) => {
    void send(dsn, e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    void send(dsn, e.reason);
  });
  return true;
}
