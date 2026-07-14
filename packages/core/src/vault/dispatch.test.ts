/** Dispatch (phases.md 1.1 DONE): typed round-trip request→response handling. */
import { describe, expect, it } from 'vitest';
import { handleVaultRequest } from './dispatch';
import { VaultSession } from './session';

describe('handleVaultRequest', () => {
  it('PING → PONG (round-trip demo), echoing the id', () => {
    const res = handleVaultRequest(new VaultSession(1000), { id: 'p1', kind: 'PING' }, 0);
    expect(res).toEqual({ id: 'p1', kind: 'PONG' });
  });

  it('INIT → READY, configures idle window and activates', () => {
    const s = new VaultSession(1000);
    const res = handleVaultRequest(s, { id: 'i1', kind: 'INIT', idleLockMs: 2000 }, 0);
    expect(res).toEqual({ id: 'i1', kind: 'READY', idleLockMs: 2000 });
    expect(s.locked).toBe(false);
    expect(s.isExpired(2000)).toBe(true);
  });

  it('STATUS reflects locked state', () => {
    const s = new VaultSession(1000);
    expect(handleVaultRequest(s, { id: 's1', kind: 'STATUS' }, 0)).toEqual({
      id: 's1',
      kind: 'STATUS',
      locked: true,
      idleLockMs: 1000,
    });
    handleVaultRequest(s, { id: 'i', kind: 'INIT' }, 0);
    expect(handleVaultRequest(s, { id: 's2', kind: 'STATUS' }, 0)).toMatchObject({ locked: false });
  });

  it('LOCK → LOCKED and locks the session', () => {
    const s = new VaultSession(1000);
    handleVaultRequest(s, { id: 'i', kind: 'INIT' }, 0);
    expect(handleVaultRequest(s, { id: 'l1', kind: 'LOCK' }, 0)).toEqual({ id: 'l1', kind: 'LOCKED' });
    expect(s.locked).toBe(true);
  });
});
