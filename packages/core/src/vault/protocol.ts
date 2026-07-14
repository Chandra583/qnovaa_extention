/**
 * Typed popup ⇄ crypto-worker vault protocol (architecture.md §3.3).
 * Discriminated unions on `kind`; every request carries a correlation `id`.
 * Zod-validated on BOTH sides of postMessage — malformed frames become a typed
 * ERROR response, never an uncaught throw that kills the worker.
 *
 * 🔒 rules.md: responses are structurally INCAPABLE of carrying raw secret bytes.
 * The ONLY byte-array response fields ever permitted are `signatureBundle`,
 * `address`, `publicKey` (added in later tasks, each with a negative test).
 * No seed/privkey/PRF/entropy field may ever appear here.
 */
import { z } from 'zod';

/** Default worker idle auto-lock window (architecture.md §3.2 — 5 min). */
export const DEFAULT_IDLE_LOCK_MS = 300_000;
/** Default per-request client timeout for correlation cleanup. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

/** Typed error codes surfaced in an ERROR response. */
export const VaultErrorCode = {
  MalformedRequest: 'MALFORMED_REQUEST',
  UnknownKind: 'UNKNOWN_KIND',
  Internal: 'INTERNAL',
} as const;
export type VaultErrorCode = (typeof VaultErrorCode)[keyof typeof VaultErrorCode];

const id = z.string().min(1);

/** Requests: popup → worker. INIT configures the auto-lock window. */
export const VaultRequestSchema = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('INIT'), idleLockMs: z.number().int().positive().optional() }),
  z.object({ id, kind: z.literal('PING') }),
  z.object({ id, kind: z.literal('STATUS') }),
  z.object({ id, kind: z.literal('LOCK') }),
]);
export type VaultRequest = z.infer<typeof VaultRequestSchema>;

/** Responses: worker → popup. Secret-free by construction (see file header). */
export const VaultResponseSchema = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('READY'), idleLockMs: z.number().int().positive() }),
  z.object({ id, kind: z.literal('PONG') }),
  z.object({ id, kind: z.literal('STATUS'), locked: z.boolean(), idleLockMs: z.number().int().positive() }),
  z.object({ id, kind: z.literal('LOCKED') }),
  z.object({
    id,
    kind: z.literal('ERROR'),
    code: z.enum(VaultErrorCode),
    message: z.string(),
  }),
]);
export type VaultResponse = z.infer<typeof VaultResponseSchema>;

/** Server-initiated events (no correlation id) — e.g. idle auto-lock fired. */
export const VaultEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('AUTO_LOCKED') }),
]);
export type VaultEvent = z.infer<typeof VaultEventSchema>;

/** Everything the popup client may receive from the worker. */
export const VaultMessageSchema = z.union([VaultResponseSchema, VaultEventSchema]);
export type VaultMessage = z.infer<typeof VaultMessageSchema>;

/** Thrown when a frame fails schema validation on either side. */
export class VaultProtocolError extends Error {
  constructor(
    message: string,
    /** The underlying Zod issues, for logging WITHOUT the raw payload (rules.md). */
    readonly issues: readonly z.core.$ZodIssue[],
  ) {
    super(message);
    this.name = 'VaultProtocolError';
  }
}

function parse<T>(schema: z.ZodType<T>, raw: unknown, what: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new VaultProtocolError(`invalid ${what}`, result.error.issues);
  }
  return result.data;
}

/** Validates an inbound request (worker side). Throws VaultProtocolError. */
export function parseVaultRequest(raw: unknown): VaultRequest {
  return parse(VaultRequestSchema, raw, 'vault request');
}

/** Validates an inbound response (popup side). Throws VaultProtocolError. */
export function parseVaultResponse(raw: unknown): VaultResponse {
  return parse(VaultResponseSchema, raw, 'vault response');
}

/** Validates any inbound worker→popup frame (response or event). */
export function parseVaultMessage(raw: unknown): VaultMessage {
  return parse(VaultMessageSchema, raw, 'vault message');
}
