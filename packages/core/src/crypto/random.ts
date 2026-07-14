/**
 * CSPRNG helper. 🔒 rules.md §1: crypto.getRandomValues ONLY — never Math.random
 * anywhere near keys, IVs, salts, or entropy.
 */

/** Returns `length` cryptographically-random bytes. */
export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}
