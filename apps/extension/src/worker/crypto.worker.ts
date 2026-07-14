/**
 * THE VAULT — the only file allowed to hold secrets (rules.md §0.1).
 * Module Web Worker, spawned by the POPUP (ADR-001). Validates every inbound frame,
 * runs crypto ops (GENERATE/UNLOCK) that touch key material, and delegates pure
 * lifecycle messages to the core dispatcher. Owns the idle auto-lock timer. Malformed
 * frames / wrong passphrase → typed ERROR, never a throw that kills the worker.
 */
import {
  VaultErrorCode,
  VaultProtocolError,
  VaultSession,
  handleVaultRequest,
  parseVaultRequest,
  type VaultEvent,
  type VaultRequest,
  type VaultResponse,
} from '@qnovaa/core';
import { type Keyring, bytesToHex, createVault, openVaultKeyring } from '@qnovaa/core/crypto';

const session = new VaultSession();
let keyring: Keyring | undefined; // 🔒 the live keyring while unlocked — worker memory only
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function post(message: VaultResponse | VaultEvent): void {
  self.postMessage(message);
}

function errorResponse(id: string, code: VaultErrorCode, message: string): VaultResponse {
  return { id, kind: 'ERROR', code, message };
}

/** Drops the keyring reference whenever the session is locked (best-effort; strings can't be zeroized). */
function syncKeyringToLock(): void {
  if (session.locked) {
    keyring = undefined;
  }
}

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
    session.lock();
    keyring = undefined;
    post({ type: 'AUTO_LOCKED' });
  }
  rearmIdleTimer();
}

/**
 * Creates a wallet. When `prf` is present the passkey gets an additive second wrap of the
 * SAME vault secret — 🔒 the passphrase wrap is written regardless (task 1.3, decision A).
 * The PRF arrives as an unexportable CryptoKey handle; the KEK is derived from it HERE,
 * inside the worker, and never leaves.
 */
async function handleGenerate(req: Extract<VaultRequest, { kind: 'GENERATE' }>): Promise<void> {
  if (keyring) {
    post(errorResponse(req.id, VaultErrorCode.Internal, 'vault already unlocked'));
    return;
  }
  let created;
  try {
    created = await createVault(req.passphrase, undefined, req.prf);
  } catch {
    // 🔒 never leak which step failed
    post(errorResponse(req.id, VaultErrorCode.AuthFailed, 'could not create vault'));
    return;
  }
  keyring = created.keyring;
  session.markActive(Date.now());
  rearmIdleTimer();
  post({
    id: req.id,
    kind: 'GENERATED',
    address: created.account.address,
    descriptor: bytesToHex(created.account.descriptor),
    envelope: created.envelope,
  });
}

/** Unlocks with either credential kind. This — not INIT — is what activates the session. */
async function handleUnlock(req: Extract<VaultRequest, { kind: 'UNLOCK' }>): Promise<void> {
  if (keyring) {
    post(errorResponse(req.id, VaultErrorCode.Internal, 'vault already unlocked'));
    return;
  }
  let opened;
  try {
    opened = await openVaultKeyring(req.envelope, req.credential);
  } catch {
    // 🔒 wrong passphrase, wrong PRF key, and a tampered envelope are DELIBERATELY
    // indistinguishable to the caller — no oracle, no details, no raw error.
    post(errorResponse(req.id, VaultErrorCode.AuthFailed, 'unlock failed'));
    return;
  }
  keyring = opened.keyring;
  session.markActive(Date.now());
  rearmIdleTimer();
  post({
    id: req.id,
    kind: 'UNLOCKED',
    address: opened.account.address,
    descriptor: bytesToHex(opened.account.descriptor),
  });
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
  let req: VaultRequest;
  try {
    req = parseVaultRequest(event.data);
  } catch (err) {
    post(
      errorResponse(
        extractId(event.data),
        VaultErrorCode.MalformedRequest,
        err instanceof VaultProtocolError ? err.message : 'invalid frame',
      ),
    );
    return;
  }

  if (req.kind === 'GENERATE') {
    void handleGenerate(req);
    return;
  }
  if (req.kind === 'UNLOCK') {
    void handleUnlock(req);
    return;
  }

  // Pure lifecycle messages (INIT/PING/STATUS/LOCK) — synchronous, no key material.
  post(handleVaultRequest(session, req, Date.now()));
  syncKeyringToLock();
  rearmIdleTimer();
};
