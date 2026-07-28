/**
 * Error-report scrubbing (phases.md 1.8.2).
 *
 * 🔒 THIS IS THE LAST GATE BEFORE BYTES LEAVE THE MACHINE. Everything reported passes through
 * `scrub()`; nothing bypasses it. rules.md §1 forbids Sentry capture of any variable that could
 * hold key material, and §0.1 bars secrets from errors entirely — so this module's job is to
 * assume the message is hostile and strip anything that could identify a user or a key.
 *
 * 🔒 The deeper defence is ARCHITECTURAL, not regex-based, and it matters more than what follows:
 * the crypto worker — the only context that ever holds a mnemonic, seed, KEK, or private key — has
 * NO reporting path at all (see `report.ts`). Nothing here is asked to out-clever a leak of the
 * actual secret; `protocol.ts` is structurally incapable of carrying raw secret bytes to the main
 * thread, so what reaches this function is main-thread data only. These patterns are the second
 * layer, not the first.
 *
 * 🔒 Main-thread only (ADR-014).
 */

/** What a redacted run becomes. Deliberately visible — a reader must SEE that scrubbing happened. */
const REDACTED = '[redacted]';

/**
 * Any 0x-prefixed hex run: addresses (40 nybbles), tx hashes (64), calldata, block hashes.
 * The task names addresses and tx hashes; the rule is broader on purpose — ANY 0x string goes.
 * Deliberately unbounded in length and case-insensitive: EIP-55 checksums are mixed-case.
 */
const HEX_0X = /0x[0-9a-fA-F]+/g;

/**
 * Bare hex runs of 32+ characters, carrying NO 0x prefix.
 *
 * This is the one that earns its keep: a BIP-39 seed is 64 hex characters and a raw private key is
 * 64 — and neither is conventionally written with an 0x prefix. A scrubber that only matched
 * `HEX_0X` would pass a seed straight through to the wire.
 */
const BARE_HEX = /\b[0-9a-fA-F]{32,}\b/g;

/**
 * Strips anything that could identify a user or a key from a single string.
 *
 * Order matters: `HEX_0X` runs first so `0xdead…` is consumed whole rather than having its
 * prefix stranded by `BARE_HEX` matching the tail.
 */
export function scrub(text: string): string {
  return text.replace(HEX_0X, REDACTED).replace(BARE_HEX, REDACTED);
}

/**
 * Scrubs an error's message and stack.
 *
 * Returns plain strings rather than the Error: an Error carries arbitrary own-properties (some
 * libraries hang a `request`, `config`, or `cause` off it) and forwarding the object would ship
 * whatever they contain. Reconstructing from two scrubbed strings means the payload can only hold
 * what this function chose to put there — an allowlist by construction, not a denylist.
 */
export function scrubError(err: unknown): { readonly type: string; readonly value: string; readonly stack: string } {
  if (err instanceof Error) {
    return {
      type: scrub(err.name),
      value: scrub(err.message),
      stack: scrub(err.stack ?? ''),
    };
  }
  // A thrown non-Error (string, object, or — classically — a rejected promise carrying a response).
  // 🔒 Never JSON.stringify it: that walks the whole object graph and is exactly how a token or a
  // decrypted payload ends up in a crash report. Record the type and nothing else.
  return { type: 'NonError', value: `non-Error thrown (${typeof err})`, stack: '' };
}
