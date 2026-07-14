/** Session lifecycle (phases.md 1.1 DONE): idle auto-lock + zeroize-on-lock. */
import { describe, expect, it } from 'vitest';
import { VaultSession } from './session';

describe('VaultSession', () => {
  it('starts locked', () => {
    expect(new VaultSession(1000).locked).toBe(true);
  });

  it('auto-locks only after the idle window elapses', () => {
    const s = new VaultSession(1000);
    s.markActive(0);
    expect(s.locked).toBe(false);
    expect(s.isExpired(999)).toBe(false);
    expect(s.isExpired(1000)).toBe(true);
  });

  it('touch() resets the idle deadline', () => {
    const s = new VaultSession(1000);
    s.markActive(0);
    s.touch(800);
    expect(s.isExpired(1000)).toBe(false); // deadline pushed to 1800
    expect(s.msUntilExpiry(1000)).toBe(800);
    expect(s.isExpired(1800)).toBe(true);
  });

  it('configure() changes the window applied on next touch', () => {
    const s = new VaultSession(1000);
    s.configure(5000);
    s.markActive(0);
    expect(s.idleLockMs).toBe(5000);
    expect(s.isExpired(4999)).toBe(false);
    expect(s.isExpired(5000)).toBe(true);
  });

  it('lock() zeroizes registered secret buffers and locks', () => {
    const s = new VaultSession(1000);
    const secret = s.register(new Uint8Array([1, 2, 3]));
    s.markActive(0);
    s.lock();
    expect([...secret]).toEqual([0, 0, 0]);
    expect(s.locked).toBe(true);
    expect(s.isExpired(999999)).toBe(false); // locked sessions never "expire"
  });

  it('lock() is idempotent', () => {
    const s = new VaultSession(1000);
    s.markActive(0);
    s.lock();
    expect(() => s.lock()).not.toThrow();
    expect(s.locked).toBe(true);
  });
});
