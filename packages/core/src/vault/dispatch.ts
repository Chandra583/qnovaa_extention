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
      // 1.1 lifecycle stand-in — task 1.3 gates activation behind passkey auth.
      session.markActive(nowMs);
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
