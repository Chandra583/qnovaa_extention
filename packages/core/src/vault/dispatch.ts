/**
 * Pure request→response dispatch for the vault worker (architecture.md §3.3).
 * The worker entry wires postMessage to this; keeping it pure makes the whole
 * protocol contract unit-testable without a Worker. No secrets, no crypto (1.1).
 */
import type { VaultRequest, VaultResponse } from './protocol';
import { VaultErrorCode } from './protocol';
import type { VaultSession } from './session';

/**
 * Handles one validated request against the session, returning the response to
 * post back. `nowMs` is injected (worker passes the real clock). Never throws for
 * protocol reasons — unknown kinds map to a typed ERROR response.
 */
export function handleVaultRequest(
  session: VaultSession,
  req: VaultRequest,
  nowMs: number,
): VaultResponse {
  switch (req.kind) {
    case 'INIT': {
      if (req.idleLockMs !== undefined) {
        session.configure(req.idleLockMs);
      }
      // 🔒 INIT configures the session; it does NOT activate it. The vault stays LOCKED
      // until a real credential unwraps it (GENERATE/UNLOCK in the worker call markActive).
      // This deletes the 1.1 stand-in that used to unlock for free — task 1.3, decision B:
      // re-auth on every popup open.
      return { id: req.id, kind: 'READY', idleLockMs: session.idleLockMs };
    }
    case 'PING': {
      session.touch(nowMs);
      return { id: req.id, kind: 'PONG' };
    }
    case 'STATUS': {
      return {
        id: req.id,
        kind: 'STATUS',
        locked: session.locked,
        idleLockMs: session.idleLockMs,
      };
    }
    case 'LOCK': {
      session.lock();
      return { id: req.id, kind: 'LOCKED' };
    }
    case 'GENERATE':
    case 'IMPORT':
    case 'UNLOCK':
    case 'REVEAL':
    case 'VERIFY_BACKUP':
    case 'CHECK_PHRASE':
    case 'SIGN_TX':
    case 'PQ_DEMO': {
      // Keyring-touching ops are handled directly in the worker (they see key material);
      // this pure sync dispatcher never sees them in practice. Reaching here means the
      // worker's switch missed a kind — fail loudly rather than silently doing nothing.
      return {
        id: req.id,
        kind: 'ERROR',
        code: VaultErrorCode.Internal,
        message: `${req.kind} must be handled in the worker`,
      };
    }
    default: {
      // Exhaustive: every VaultRequest kind is handled above.
      const _exhaustive: never = req;
      return {
        id: (_exhaustive as { id: string }).id,
        kind: 'ERROR',
        code: VaultErrorCode.UnknownKind,
        message: 'unknown request kind',
      };
    }
  }
}
