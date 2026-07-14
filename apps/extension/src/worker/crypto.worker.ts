/**
 * THE VAULT — the only file allowed to hold secrets (rules.md §0.1).
 * Module Web Worker, spawned by the POPUP (ADR-001). Validates every inbound
 * frame, dispatches through the pure core handler, and owns the idle auto-lock
 * timer. A malformed frame becomes a typed ERROR response — it never throw-kills
 * the worker (rules.md §2 Process boundaries). No key material until task 1.2.
 */
import {
  VaultErrorCode,
  VaultProtocolError,
  VaultSession,
  handleVaultRequest,
  parseVaultRequest,
  type VaultEvent,
  type VaultResponse,
} from '@qnovaa/core';

const session = new VaultSession();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function post(message: VaultResponse | VaultEvent): void {
  self.postMessage(message);
}

/** Re-arms the idle timer to fire exactly when the session would auto-lock. */
function rearmIdleTimer(): void {
  if (idleTimer !== undefined) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  if (session.locked) {
    return;
  }
  idleTimer = setTimeout(onIdle, session.msUntilExpiry(Date.now()));
}

function onIdle(): void {
  if (session.isExpired(Date.now())) {
    session.lock(); // 🔒 zeroizes registered secrets
    post({ type: 'AUTO_LOCKED' });
  }
  rearmIdleTimer();
}

/** Best-effort id extraction for error responses when the frame is malformed. */
function extractId(raw: unknown): string {
  if (raw !== null && typeof raw === 'object' && 'id' in raw) {
    const value = (raw as { id: unknown }).id;
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return 'unknown';
}

self.onmessage = (event: MessageEvent): void => {
  try {
    const req = parseVaultRequest(event.data);
    post(handleVaultRequest(session, req, Date.now()));
  } catch (err) {
    // 🔒 never log the raw payload; surface a typed error only
    post({
      id: extractId(event.data),
      kind: 'ERROR',
      code: VaultErrorCode.MalformedRequest,
      message: err instanceof VaultProtocolError ? err.message : 'invalid frame',
    });
    return;
  }
  rearmIdleTimer();
};
