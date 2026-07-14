/**
 * Pure vault session state machine (architecture.md §3.2 lock lifecycle).
 * Tracks locked/active state + the idle auto-lock deadline, and owns the set of
 * transient secret buffers to zeroize on lock. `now` is always injected — no
 * `Date.now()` here, so the timer logic is fully deterministic under test.
 *
 * NOTE (1.1): `markActive` is a lifecycle STAND-IN for a real unlock — task 1.3
 * replaces it with passkey/passphrase auth. No key material exists yet.
 */
import { DEFAULT_IDLE_LOCK_MS } from './protocol';
import { zeroizeAll } from './zeroize';

export class VaultSession {
  private active = false;
  private idleMs: number;
  private deadlineMs = 0;
  private readonly secrets = new Set<Uint8Array>();

  constructor(idleLockMs: number = DEFAULT_IDLE_LOCK_MS) {
    this.idleMs = idleLockMs;
  }

  /** True while locked (the safe default). */
  get locked(): boolean {
    return !this.active;
  }

  /** Configured idle auto-lock window in ms. */
  get idleLockMs(): number {
    return this.idleMs;
  }

  /** Sets the idle window; takes effect on the next `touch`. */
  configure(idleLockMs: number): void {
    this.idleMs = idleLockMs;
  }

  /**
   * Registers a transient secret buffer to be zeroized on lock.
   * Populated by the keyring/KDF in task 1.2; returns the buffer for chaining.
   */
  register(buf: Uint8Array): Uint8Array {
    this.secrets.add(buf);
    return buf;
  }

  /** Activates the session and arms the idle timer (1.1 unlock stand-in). */
  markActive(nowMs: number): void {
    this.active = true;
    this.touch(nowMs);
  }

  /** Resets the idle deadline — called on legitimate user-initiated operations. */
  touch(nowMs: number): void {
    this.deadlineMs = nowMs + this.idleMs;
  }

  /** True once the idle window has elapsed (only while active). */
  isExpired(nowMs: number): boolean {
    return this.active && nowMs >= this.deadlineMs;
  }

  /** Milliseconds until auto-lock, floored at 0. */
  msUntilExpiry(nowMs: number): number {
    return Math.max(0, this.deadlineMs - nowMs);
  }

  /** 🔒 Zeroizes every registered secret buffer and locks. Idempotent. */
  lock(): void {
    zeroizeAll(...this.secrets);
    this.secrets.clear();
    this.active = false;
    this.deadlineMs = 0;
  }
}
