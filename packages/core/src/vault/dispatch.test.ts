/**
 * Dispatch (phases.md 1.1 DONE + 1.3 DONE): typed round-trip request→response handling,
 * and 🔒 the negative that matters most in 1.3 — INIT does NOT unlock the vault.
 */
import { describe, expect, it } from 'vitest';
import { handleVaultRequest } from './dispatch';
import { VaultSession } from './session';

describe('handleVaultRequest', () => {
  it('PING → PONG (round-trip demo), echoing the id', () => {
    const res = handleVaultRequest(new VaultSession(1000), { id: 'p1', kind: 'PING' }, 0);
    expect(res).toEqual({ id: 'p1', kind: 'PONG' });
  });

  it('INIT → READY and configures the idle window', () => {
    const s = new VaultSession(1000);
    const res = handleVaultRequest(s, { id: 'i1', kind: 'INIT', idleLockMs: 2000 }, 0);
    expect(res).toEqual({ id: 'i1', kind: 'READY', idleLockMs: 2000 });
  });

  it('🔒 INIT leaves the vault LOCKED (the 1.1 unlock stand-in is gone)', () => {
    const s = new VaultSession(1000);
    handleVaultRequest(s, { id: 'i1', kind: 'INIT', idleLockMs: 2000 }, 0);
    expect(s.locked).toBe(true);
    expect(handleVaultRequest(s, { id: 's1', kind: 'STATUS' }, 0)).toMatchObject({ locked: true });
  });

  it('🔒 a full INIT→PING→STATUS cycle never unlocks without a credential', () => {
    const s = new VaultSession(1000);
    handleVaultRequest(s, { id: 'i', kind: 'INIT' }, 0);
    handleVaultRequest(s, { id: 'p', kind: 'PING' }, 0);
    expect(handleVaultRequest(s, { id: 's', kind: 'STATUS' }, 0)).toMatchObject({ locked: true });
  });

  it('STATUS reflects locked state (unlock comes from the session, not from INIT)', () => {
    const s = new VaultSession(1000);
    expect(handleVaultRequest(s, { id: 's1', kind: 'STATUS' }, 0)).toEqual({
      id: 's1',
      kind: 'STATUS',
      locked: true,
      idleLockMs: 1000,
    });
    // Only a successful credential unwrap activates the session (the worker calls this
    // after GENERATE/UNLOCK) — INIT no longer does.
    s.markActive(0);
    expect(handleVaultRequest(s, { id: 's2', kind: 'STATUS' }, 0)).toMatchObject({ locked: false });
  });

  it('LOCK → LOCKED and locks the session', () => {
    const s = new VaultSession(1000);
    s.markActive(0);
    expect(handleVaultRequest(s, { id: 'l1', kind: 'LOCK' }, 0)).toEqual({ id: 'l1', kind: 'LOCKED' });
    expect(s.locked).toBe(true);
  });
});
