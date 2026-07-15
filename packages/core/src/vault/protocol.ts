/**
 * Typed popup ⇄ crypto-worker vault protocol (architecture.md §3.3).
 * Discriminated unions on `kind`; every request carries a correlation `id`.
 * Zod-validated on BOTH sides of postMessage — malformed frames become a typed
 * ERROR response, never an uncaught throw that kills the worker.
 *
 * 🔒 rules.md: responses carry NO secrets — with exactly ONE audited exception.
 *
 * Permitted response payloads are public: `address`, `descriptor`, the ciphertext `envelope`,
 * and (in later tasks) `signatureBundle` / `publicKey`. No seed, private key, PRF output,
 * KEK, or entropy field may EVER appear here.
 *
 * THE EXCEPTION (task 1.4.2.1, ADR-012): `MNEMONIC { words }`. A phrase the user can write
 * down must, by definition, reach the main thread — there is no way to display words without
 * displaying them. It is single-use, refused after backup verification, never stored, and
 * never copyable. See the schema member below for the full fence. Founder-approved.
 * 🔒 DO NOT add a second one.
 *
 * NOTE (task 1.3): `VaultRequest` is NOT JSON-serializable — it can carry a `CryptoKey`
 * handle. Never log, persist, or replay a request frame.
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
  /** Wrong passphrase, wrong PRF key, or a tampered envelope — deliberately undifferentiated. */
  AuthFailed: 'AUTH_FAILED',
  /** 🔒 The one-time mnemonic grant was already spent, or backup is already verified. */
  RevealRefused: 'REVEAL_REFUSED',
  /** The backup quiz answers did not match. */
  BackupFailed: 'BACKUP_FAILED',
  /** An import phrase failed BIP-39 word/checksum validation. */
  BadPhrase: 'BAD_PHRASE',
  /** 🔒 A SIGN_TX for a chainId outside the sign allowlist (only BSC 56/97 are sign-capable). */
  ChainNotAllowed: 'CHAIN_NOT_ALLOWED',
  /** Signing failed (bad intent, vault locked) — deliberately undifferentiated. */
  SignFailed: 'SIGN_FAILED',
  Internal: 'INTERNAL',
} as const;
export type VaultErrorCode = (typeof VaultErrorCode)[keyof typeof VaultErrorCode];

const id = z.string().min(1);
const passphrase = z.string().min(1);

/** Only the four MVP chains; the worker further restricts SIGNING to the sign-capable ones. */
const chainId = z.union([z.literal(1), z.literal(56), z.literal(97), z.literal(137)]);

/**
 * A ready-to-sign transaction (task 1.5.3). Mirrors `tx/types.ts` TxIntent. bigint fields cross
 * postMessage natively (structured clone). 🔒 `chainId` is what the worker's allowlist keys off.
 */
export const TxIntentSchema = z.object({
  chainId,
  to: z.string(),
  value: z.bigint(),
  data: z.string(),
  nonce: z.number().int().min(0),
  gasLimit: z.bigint(),
  gasPrice: z.bigint(),
});

/**
 * One KEK-wrapped copy of the SHARED vault secret (base64 fields).
 * `pass` (Argon2id) is ALWAYS present; `prf` (WebAuthn) is additive — never a
 * replacement (rules.md §3 Auth; architecture.md §3.1 specifies both in the v1 layout).
 * 🔒 `credentialId` and `prfSalt` are PUBLIC: the salt is a domain separator for the
 * PRF evaluation, not a secret. The KEK itself is never stored, in either wrap.
 */
export const VaultWrapSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pass'),
    iv: z.string(),
    wrappedKey: z.string(),
  }),
  z.object({
    kind: z.literal('prf'),
    credentialId: z.string(),
    prfSalt: z.string(),
    iv: z.string(),
    wrappedKey: z.string(),
  }),
]);
export type VaultWrap = z.infer<typeof VaultWrapSchema>;

/**
 * VaultEnvelope v1 — the at-rest ciphertext container (architecture.md §3.1). Defined
 * here (as the zod schema) so it's the single source of truth for BOTH the crypto that
 * produces it and the protocol frames that carry it. Binary fields are base64 strings.
 */
export const VaultEnvelopeSchema = z.object({
  v: z.literal(1),
  kdf: z.object({
    alg: z.literal('argon2id'),
    memorySize: z.number().int().positive(),
    iterations: z.number().int().positive(),
    parallelism: z.number().int().positive(),
    salt: z.string(),
  }),
  wraps: z.array(VaultWrapSchema).min(1),
  iv: z.string(),
  aad: z.object({ v: z.literal(1), descriptorSet: z.array(z.string()) }),
  ct: z.string(),
});
export type VaultEnvelopeV1 = z.infer<typeof VaultEnvelopeSchema>;

/**
 * 🔒 The PRF key handle (task 1.3). WebAuthn is a DOM API, so the PRF output can only be
 * obtained on the main thread — that is unavoidable. What IS avoidable is raw secret bytes
 * crossing postMessage: the popup imports the PRF output into an HKDF `CryptoKey`
 * (WebCrypto forces extractable=false) and wipes the raw buffer, so only an UNEXPORTABLE
 * handle travels. `z.instanceof(CryptoKey)` makes that structural: a frame carrying raw
 * bytes or a string in this slot is REJECTED by the schema, not merely discouraged.
 */
const prfKey = z.instanceof(CryptoKey);

/** How the caller proves it may unwrap the vault secret. Secrets travel IN only, never OUT. */
export const VaultCredentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pass'), passphrase }),
  z.object({ kind: z.literal('prf'), credentialId: z.string(), key: prfKey }),
]);
export type VaultCredential = z.infer<typeof VaultCredentialSchema>;

/** Registration material for the additive PRF wrap, supplied at vault creation. */
export const PrfEnrollmentSchema = z.object({
  credentialId: z.string(),
  prfSalt: z.string(),
  key: prfKey,
});
export type PrfEnrollment = z.infer<typeof PrfEnrollmentSchema>;

/** Requests: popup → worker. Secrets travel IN (they only ever go IN, never OUT). */
export const VaultRequestSchema = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('INIT'), idleLockMs: z.number().int().positive().optional() }),
  z.object({ id, kind: z.literal('PING') }),
  z.object({ id, kind: z.literal('STATUS') }),
  z.object({ id, kind: z.literal('LOCK') }),
  // 🔒 `passphrase` is REQUIRED even when enrolling a passkey: the passphrase wrap is always
  // present, so PRF can never become the sole unlock path (rules.md §3 Auth).
  z.object({ id, kind: z.literal('GENERATE'), passphrase, prf: PrfEnrollmentSchema.optional() }),
  z.object({
    id,
    kind: z.literal('UNLOCK'),
    credential: VaultCredentialSchema,
    envelope: VaultEnvelopeSchema,
  }),
  // Task 1.4 — onboarding.
  // 🔒 Import: the user TYPES the phrase, so it necessarily exists on the main thread; it
  // travels IN (the allowed direction) and is checksum-validated inside the worker.
  z.object({
    id,
    kind: z.literal('IMPORT'),
    phrase: z.string().min(1),
    passphrase,
    prf: PrfEnrollmentSchema.optional(),
  }),
  /** Draft-phrase validation for the import UI. Words travel IN only; booleans come back. */
  z.object({ id, kind: z.literal('CHECK_PHRASE'), words: z.array(z.string()).min(1).max(24) }),
  /** 🔒 The single-use mnemonic grant. The worker REFUSES a second one. See MnemonicSchema. */
  z.object({ id, kind: z.literal('REVEAL') }),
  /** 🔒 Quiz answers are graded IN THE WORKER — the popup is never told the correct words. */
  z.object({
    id,
    kind: z.literal('VERIFY_BACKUP'),
    answers: z
      .array(z.object({ index: z.number().int().min(0).max(23), word: z.string().min(1) }))
      .min(1)
      .max(24),
  }),
  /**
   * 🔒 Sign a transaction (task 1.5.3). The intent carries `chainId` so the WORKER can enforce the
   * sign allowlist on what it actually reads — it rejects any non-sign-capable chain (ETH/Polygon)
   * before touching a key. `value`/`gasLimit`/`gasPrice` are bigint (structured-clone-safe).
   */
  z.object({
    id,
    kind: z.literal('SIGN_TX'),
    accountIndex: z.number().int().min(0),
    intent: TxIntentSchema,
  }),
]);
export type VaultRequest = z.infer<typeof VaultRequestSchema>;

/** Responses: worker → popup. Secret-free by construction (see file header). */
export const VaultResponseSchema = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('READY'), idleLockMs: z.number().int().positive() }),
  z.object({ id, kind: z.literal('PONG') }),
  z.object({ id, kind: z.literal('STATUS'), locked: z.boolean(), idleLockMs: z.number().int().positive() }),
  z.object({ id, kind: z.literal('LOCKED') }),
  // 🔒 GENERATED/UNLOCKED carry ONLY public data: checksummed address, descriptor hex,
  // and (on create) the ciphertext envelope. NEVER a mnemonic/seed/private key.
  z.object({
    id,
    kind: z.literal('GENERATED'),
    address: z.string(),
    descriptor: z.string(),
    envelope: VaultEnvelopeSchema,
  }),
  z.object({ id, kind: z.literal('UNLOCKED'), address: z.string(), descriptor: z.string() }),
  // 🔒 SIGNED carries only PUBLIC data — a signed transaction is broadcast to the whole network,
  // so `rawTx` and `hash` are not secrets. This is NOT a new secret-carrying response.
  z.object({ id, kind: z.literal('SIGNED'), rawTx: z.string(), hash: z.string() }),
  /**
   * ⚠️🔒 THE ONE EXCEPTION TO "RESPONSES CARRY NO SECRETS" (task 1.4.2.1, ADR-012).
   *
   * A mnemonic the user can WRITE DOWN is, by definition, a mnemonic that reached the main
   * thread. There is no way to display words without displaying them. phases.md 1.4.2.1
   * sanctions a "short-lived worker grant"; founder signed off on this shape.
   *
   * It is fenced as hard as the design allows:
   *   - SINGLE-USE: the worker refuses a second REVEAL for the life of the keyring.
   *   - PRE-VERIFICATION ONLY: refused once backup is verified — so it can never be used
   *     later as an export/exfiltration path.
   *   - The popup renders it in a transient component and NEVER puts it in the zustand
   *     store, a log, storage, or the clipboard (copy is deliberately not offered).
   *
   * 🔒 DO NOT add any other secret-carrying response member. This one is audited, tested,
   * and load-bearing for a product requirement. The next one will not be.
   */
  z.object({ id, kind: z.literal('MNEMONIC'), words: z.array(z.string()).min(12).max(24) }),
  /** Quiz verdict. 🔒 Pass/fail ONLY — never the expected words. */
  z.object({ id, kind: z.literal('BACKUP'), ok: z.boolean() }),
  /** Draft-phrase verdict for the import UI. Booleans only. */
  z.object({
    id,
    kind: z.literal('PHRASE_CHECK'),
    wordValid: z.array(z.boolean()),
    checksumOk: z.boolean(),
  }),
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
