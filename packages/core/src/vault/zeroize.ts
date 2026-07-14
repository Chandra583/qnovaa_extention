/**
 * Best-effort secret-buffer wipe (rules.md §2 Process boundaries).
 * JS zeroization is best-effort (GC may have copied) — we do it anyway and
 * minimize secret lifetime. Used by the worker/session before releasing buffers.
 */

/** Overwrites a byte buffer with zeros in place. */
export function zeroize(buf: Uint8Array): void {
  buf.fill(0);
}

/** Zeroizes every provided buffer (skips nullish slots). */
export function zeroizeAll(...bufs: readonly (Uint8Array | null | undefined)[]): void {
  for (const buf of bufs) {
    if (buf) {
      buf.fill(0);
    }
  }
}
