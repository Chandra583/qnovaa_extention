/**
 * Typed popup ⇄ crypto-worker vault protocol (architecture.md §3.3).
 * 🔒 When implemented (task 1.1.2), response types MUST be structurally incapable
 * of carrying raw secret bytes — signature/address/pubkey fields only, zod-validated
 * on BOTH sides. Never add a raw/debug/misc byte field (rules.md §1 Key handling).
 */

/** Discriminated union of worker requests. Implemented in task 1.1.2. */
export type VaultRequest = never; // task 1.1.2

/** Discriminated union of worker responses — structurally secret-free. Task 1.1.2. */
export type VaultResponse = never; // task 1.1.2
