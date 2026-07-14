/**
 * The one-time mnemonic grant (phases.md 1.4.2.1, ADR-012).
 * 🔒 `MNEMONIC` is the only secret-carrying response in the protocol. These are the negative
 * tests that keep it from becoming a key-export oracle. If one of these ever fails, the new
 * code is wrong — not the test (rules.md §2 Workflow).
 */
import { describe, expect, it } from 'vitest';
import { MnemonicGrant } from './grant';

describe('MnemonicGrant', () => {
  it('🔒 fails closed by default — a fresh grant reveals nothing', () => {
    const grant = new MnemonicGrant();
    expect(grant.canReveal).toBe(false);
    expect(grant.spend()).toBe(false);
  });

  it('opens exactly once for a freshly generated wallet', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    expect(grant.canReveal).toBe(true);
    expect(grant.spend()).toBe(true);
  });

  it('🔒 REFUSES a second reveal — the grant is single-use', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    expect(grant.spend()).toBe(true);
    expect(grant.spend()).toBe(false); // the whole point
    expect(grant.spend()).toBe(false); // and it stays refused
    expect(grant.canReveal).toBe(false);
  });

  it('🔒 NEVER opens for an unlocked or imported wallet (no "show me my seed again")', () => {
    const grant = new MnemonicGrant();
    grant.openFor(false); // unlock / import
    expect(grant.canReveal).toBe(false);
    expect(grant.spend()).toBe(false);
    expect(grant.verified).toBe(true);
  });

  it('🔒 REFUSES a reveal once the backup quiz has passed', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    grant.markVerified();
    expect(grant.canReveal).toBe(false);
    expect(grant.spend()).toBe(false);
  });

  it('🔒 verification permanently closes the path — even before any reveal was spent', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    expect(grant.canReveal).toBe(true);
    grant.markVerified(); // user got it right on a re-shown screen
    expect(grant.canReveal).toBe(false);
  });

  it('🔒 close() (lock / auto-lock) returns it to the fail-closed state', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    grant.close();
    expect(grant.canReveal).toBe(false);
    expect(grant.spend()).toBe(false);
  });

  it('🔒 a lock/unlock cycle cannot re-open the window', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    grant.spend();
    grant.close(); // vault locks
    grant.openFor(false); // …and the user unlocks the now-persisted vault
    expect(grant.canReveal).toBe(false);
  });

  it('a NEW wallet after a wipe legitimately gets a fresh window', () => {
    const grant = new MnemonicGrant();
    grant.openFor(true);
    grant.spend();
    grant.markVerified();
    grant.close();
    grant.openFor(true); // user wiped and created a brand-new wallet
    expect(grant.canReveal).toBe(true);
  });
});
