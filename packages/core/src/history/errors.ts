/**
 * Typed history errors (task 1.5.7).
 *
 * 🔒 rules.md §2: errors surfaced to users are mapped/typed — never a raw provider string.
 * That rule has extra bite here: the request URL carries the user's API key, and the query
 * carries their address. So `HistoryError` holds a CODE and a message WE authored, and nothing
 * else. It never wraps the URL, the key, the address, or the explorer's own `message` field.
 * A negative test asserts the key cannot be recovered from any error this module throws.
 */

/** What went wrong, in terms the UI can act on. */
export type HistoryErrorCode =
  /** The feature is on but no key is set. Never reaches the network. */
  | 'no-key'
  /** The explorer rejected the key. Actionable: the user fixes it in Settings. */
  | 'bad-key'
  /** Free-tier rate limit. Transient, but we stop for the session rather than burn their quota. */
  | 'rate-limited'
  /** We have no index for this chain. Thrown at construction, before any request. */
  | 'unsupported-chain'
  /** Network/transport failure, or a non-200. Transient. */
  | 'unavailable'
  /** A 200 whose body we could not trust. Treated as a failure, never as "no transactions". */
  | 'malformed';

/**
 * 🔒 Carries a code and an authored message. NOTHING else — no payload, no cause chain.
 * Mirrors `RpcUnavailableError`, which likewise carries only a count.
 */
export class HistoryError extends Error {
  constructor(
    readonly code: HistoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'HistoryError';
  }
}
