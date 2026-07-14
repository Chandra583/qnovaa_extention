/**
 * Platform-agnostic scheduling seam (architecture.md §7) — chrome.alarms in the
 * extension, visibility-aware timers on web 🔮, BGTask/WorkManager on mobile 🔮.
 * Extension impl lands with the pending-tx ledger in task 1.5.6.
 */

/** Named one-shot scheduling implemented by each shell. */
export interface Scheduler {
  /** Schedules `callback` to fire once after `delayMs`, keyed by `name`. Task 1.5.6. */
  schedule(name: string, delayMs: number, callback: () => void): void;
  /** Cancels a pending schedule by name (no-op if absent). */
  cancel(name: string): void;
}
