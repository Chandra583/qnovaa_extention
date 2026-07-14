/**
 * Transaction pipeline types (architecture.md §5) — placeholders until the send
 * flow lands. 🔒 All value math will be bigint; floats are banned (rules.md §1 Crypto).
 */

/**
 * What the worker is asked to sign. Minimal 1.2 shape: a raw 32-byte digest for one
 * account. The full transaction/typed-data request is defined in task 1.5.3.
 */
export interface SignRequest {
  readonly accountIndex: number;
  readonly digest: Uint8Array;
}

/** A user-level transaction intent entering tx/build. Defined in task 1.5.3. */
export type TxIntent = unknown; // task 1.5.3
