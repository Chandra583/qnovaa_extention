/**
 * Transaction pipeline types (architecture.md §5) — placeholders until the send
 * flow lands. 🔒 All value math will be bigint; floats are banned (rules.md §1 Crypto).
 */

/** What the worker is asked to sign (chain-allowlist-checked). Defined in task 1.5.3. */
export type SignRequest = unknown; // task 1.5.3

/** A user-level transaction intent entering tx/build. Defined in task 1.5.3. */
export type TxIntent = unknown; // task 1.5.3
