/**
 * Platform-agnostic persistence seam (architecture.md §7).
 * 🔒 Core never imports platform storage APIs — shells implement this
 * (chrome.storage.local / IndexedDB / MMKV). Extension impl lands in task 1.2.6.
 * 🔒 Everything persisted through this interface is ciphertext or public metadata.
 */

/** Minimal string→string async KV store implemented by each shell. */
export interface StorageAdapter {
  /** Returns the stored value or null. Extension impl in task 1.2.6. */
  get(key: string): Promise<string | null>;
  /** Stores a value (ciphertext/public data ONLY — rules.md Prime Directive 2). */
  set(key: string, value: string): Promise<void>;
  /** Removes a key. */
  remove(key: string): Promise<void>;
}
