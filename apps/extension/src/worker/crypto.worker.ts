/**
 * THE VAULT — the only file allowed to hold secrets (rules.md §0.1).
 * Module Web Worker, spawned by the POPUP (ADR-001). Validates every inbound frame,
 * runs crypto ops (GENERATE/UNLOCK) that touch key material, and delegates pure
 * lifecycle messages to the core dispatcher. Owns the idle auto-lock timer. Malformed
 * frames / wrong passphrase → typed ERROR, never a throw that kills the worker.
 */
import {
  VaultErrorCode,
  VaultProtocolError,
  MnemonicGrant,
  VaultSession,
  handleVaultRequest,
  isSignCapable,
  parseVaultRequest,
  type VaultEvent,
  type VaultRequest,
  type VaultResponse,
} from '@qnovaa/core';
import {
  type Keyring,
  bytesToHex,
  checkPhrase,
  createVault,
  importVault,
  openVaultKeyring,
  signIntent,
  runPqLab,
  PQ_LAB_CHAIN_ID,
} from '@qnovaa/core/crypto';

const session = new VaultSession();
let keyring: Keyring | undefined; // 🔒 the live keyring while unlocked — worker memory only
let idleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * 🔒 THE ONE-TIME MNEMONIC GRANT (task 1.4.2.1, ADR-012) — a tested state machine in core,
 * not loose booleans here. Fails closed; single-use; never opens for an existing wallet;
 * permanently closed once the backup quiz passes. See core/vault/grant.ts + grant.test.ts.
 */
const grant = new MnemonicGrant();

/**
 * Called whenever a keyring enters the worker. `freshlyGenerated` is the ONLY thing that opens
 * the reveal window — an unlocked or imported wallet already had its phrase, so there is
 * deliberately no "show me my seed phrase again" path (that would be key export; rules.md §4).
 */
function adoptKeyring(kr: Keyring, freshlyGenerated: boolean): void {
  keyring = kr;
  grant.openFor(freshlyGenerated);
  session.markActive(Date.now());
  rearmIdleTimer();
}

function post(message: VaultResponse | VaultEvent): void {
  self.postMessage(message);
}

function errorResponse(id: string, code: VaultErrorCode, message: string): VaultResponse {
  return { id, kind: 'ERROR', code, message };
}

/** Drops the keyring reference whenever the session is locked (best-effort; strings can't be zeroized). */
function syncKeyringToLock(): void {
  if (session.locked) {
    keyring = undefined;
    grant.close(); // 🔒 back to fail-closed
  }
}

function rearmIdleTimer(): void {
  if (idleTimer !== undefined) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  if (session.locked) {
    return;
  }
  idleTimer = setTimeout(onIdle, session.msUntilExpiry(Date.now()));
}

function onIdle(): void {
  if (session.isExpired(Date.now())) {
    session.lock();
    syncKeyringToLock();
    post({ type: 'AUTO_LOCKED' });
  }
  rearmIdleTimer();
}

/**
 * Creates a wallet. When `prf` is present the passkey gets an additive second wrap of the
 * SAME vault secret — 🔒 the passphrase wrap is written regardless (task 1.3, decision A).
 * The PRF arrives as an unexportable CryptoKey handle; the KEK is derived from it HERE,
 * inside the worker, and never leaves.
 */
async function handleGenerate(req: Extract<VaultRequest, { kind: 'GENERATE' }>): Promise<void> {
  if (keyring) {
    post(errorResponse(req.id, VaultErrorCode.Internal, 'vault already unlocked'));
    return;
  }
  let created;
  try {
    created = await createVault(req.passphrase, undefined, req.prf);
  } catch {
    // 🔒 never leak which step failed
    post(errorResponse(req.id, VaultErrorCode.AuthFailed, 'could not create vault'));
    return;
  }
  // 🔒 A brand-new wallet is the ONLY state that opens the reveal window (grant.openFor(true)).
  adoptKeyring(created.keyring, true);
  post({
    id: req.id,
    kind: 'GENERATED',
    address: created.account.address,
    descriptor: bytesToHex(created.account.descriptor),
    envelope: created.envelope,
  });
}

/**
 * Imports an existing wallet (task 1.4.3). The user already HAS the phrase, so backup is
 * implied — 🔒 and the grant stays CLOSED: an imported wallet can never be made to cough its
 * mnemonic back up.
 */
async function handleImport(req: Extract<VaultRequest, { kind: 'IMPORT' }>): Promise<void> {
  if (keyring) {
    post(errorResponse(req.id, VaultErrorCode.Internal, 'vault already unlocked'));
    return;
  }
  let imported;
  try {
    imported = await importVault(req.phrase, req.passphrase, undefined, req.prf);
  } catch {
    // ethers rejects a bad checksum — the phrase never leaves the worker either way.
    post(errorResponse(req.id, VaultErrorCode.BadPhrase, 'invalid recovery phrase'));
    return;
  }
  adoptKeyring(imported.keyring, false); // 🔒 not freshly generated → no reveal, ever
  post({
    id: req.id,
    kind: 'GENERATED',
    address: imported.account.address,
    descriptor: bytesToHex(imported.account.descriptor),
    envelope: imported.envelope,
  });
}

/**
 * ⚠️🔒 THE ONE-TIME MNEMONIC GRANT (task 1.4.2.1, ADR-012). The only response in the whole
 * protocol that carries a secret. Refused if already spent, if backup is already verified,
 * or if there is no fresh keyring — so it exists ONLY in the window between "wallet created"
 * and "user wrote it down", and can never become a key-export path.
 */
function handleReveal(req: Extract<VaultRequest, { kind: 'REVEAL' }>): void {
  if (!keyring) {
    post(errorResponse(req.id, VaultErrorCode.RevealRefused, 'vault locked'));
    return;
  }
  // 🔒 Burn the grant BEFORE releasing the words — a throw mid-flight must not yield a second.
  if (!grant.spend()) {
    post(errorResponse(req.id, VaultErrorCode.RevealRefused, 'mnemonic grant already spent'));
    return;
  }
  session.touch(Date.now());
  rearmIdleTimer();
  post({ id: req.id, kind: 'MNEMONIC', words: [...keyring.words] });
}

/**
 * 🔒 Grades the backup quiz INSIDE the worker (task 1.4.2.2). The popup submits
 * {position, word} pairs and learns only pass/fail — it is never told the correct words, so
 * it cannot be turned into a mnemonic oracle by guessing one position at a time.
 */
function handleVerifyBackup(req: Extract<VaultRequest, { kind: 'VERIFY_BACKUP' }>): void {
  if (!keyring) {
    post(errorResponse(req.id, VaultErrorCode.BackupFailed, 'vault locked'));
    return;
  }
  const ok = keyring.verifyBackup(req.answers);
  if (ok) {
    grant.markVerified(); // 🔒 permanently closes the reveal path for this keyring
  }
  session.touch(Date.now());
  rearmIdleTimer();
  post({ id: req.id, kind: 'BACKUP', ok });
}

/**
 * Per-word BIP-39 validation for the import UI (task 1.4.3). Draft words travel IN; only
 * booleans come back. 🔒 The 2048-word list stays in the worker — importing ethers into the
 * popup would put BIP-39 machinery on the main thread and break the 1.2 boundary.
 */
function handleCheckPhrase(req: Extract<VaultRequest, { kind: 'CHECK_PHRASE' }>): void {
  const { wordValid, checksumOk } = checkPhrase(req.words);
  post({ id: req.id, kind: 'PHRASE_CHECK', wordValid: [...wordValid], checksumOk });
}

/** Unlocks with either credential kind. This — not INIT — is what activates the session. */
async function handleUnlock(req: Extract<VaultRequest, { kind: 'UNLOCK' }>): Promise<void> {
  if (keyring) {
    post(errorResponse(req.id, VaultErrorCode.Internal, 'vault already unlocked'));
    return;
  }
  let opened;
  try {
    opened = await openVaultKeyring(req.envelope, req.credential);
  } catch {
    // 🔒 wrong passphrase, wrong PRF key, and a tampered envelope are DELIBERATELY
    // indistinguishable to the caller — no oracle, no details, no raw error.
    post(errorResponse(req.id, VaultErrorCode.AuthFailed, 'unlock failed'));
    return;
  }
  // 🔒 An existing (persisted) wallet was necessarily backed up already — so no REVEAL for it.
  // There is deliberately NO "show me my seed phrase again" path: that would be a key-export
  // feature, and rules.md §4 requires explicit founder sign-off for anything of that shape.
  adoptKeyring(opened.keyring, false);
  post({
    id: req.id,
    kind: 'UNLOCKED',
    address: opened.account.address,
    descriptor: bytesToHex(opened.account.descriptor),
  });
}

/**
 * Signs a transaction (task 1.5.3.4). 🔒 THE CHAIN ALLOWLIST IS ENFORCED HERE — the worker reads
 * the intent's chainId and refuses to sign for anything but BSC (56/97). This is the control
 * rules.md §1 demands ("the worker must reject sign requests for ETH/Polygon"); UI hiding is
 * convenience, THIS is the boundary. A signed tx is public, so the response carries no secret.
 */
async function handleSignTx(req: Extract<VaultRequest, { kind: 'SIGN_TX' }>): Promise<void> {
  if (!keyring) {
    post(errorResponse(req.id, VaultErrorCode.SignFailed, 'vault locked'));
    return;
  }
  // 🔒 The gate. Reject before touching a key.
  if (!isSignCapable(req.intent.chainId)) {
    post(
      errorResponse(
        req.id,
        VaultErrorCode.ChainNotAllowed,
        `chain ${String(req.intent.chainId)} is read-only — signing refused`,
      ),
    );
    return;
  }
  let signed;
  try {
    const signer = keyring.signerFor(req.accountIndex);
    signed = await signIntent(signer, req.accountIndex, req.intent);
  } catch {
    post(errorResponse(req.id, VaultErrorCode.SignFailed, 'could not sign transaction'));
    return;
  }
  session.touch(Date.now()); // signing is a legitimate user-initiated op — reset idle
  rearmIdleTimer();
  post({ id: req.id, kind: 'SIGNED', rawTx: signed.rawTx, hash: signed.hash });
}

/**
 * 🔒 PQ Lab — the testnet post-quantum signing DEMONSTRATION (ADR-022, phases.md 1.9.5).
 *
 * Nothing here is broadcast, nothing is a transaction, no account is created. The chain gate is
 * enforced in THREE independent places and all three must agree: this handler's assertion, the
 * core signer's own refusal (`mldsa.ts` — any chain but 97 throws), and the response schema, which
 * pins `chainId` to the literal 97 so a mainnet PQ frame cannot even be encoded.
 *
 * 🔒 The request carries no message and no digest — `runPqLab` composes its own EIP-191 message,
 * so this is not a blind-signing oracle. Errors are deliberately undifferentiated.
 */
async function handlePqDemo(req: Extract<VaultRequest, { kind: 'PQ_DEMO' }>): Promise<void> {
  if (!keyring) {
    post(errorResponse(req.id, VaultErrorCode.SignFailed, 'vault locked'));
    return;
  }
  // 🔒 Belt and braces: PQ_LAB_CHAIN_ID is a constant, but assert it before touching a key.
  if (PQ_LAB_CHAIN_ID !== 97 || !isSignCapable(PQ_LAB_CHAIN_ID)) {
    post(errorResponse(req.id, VaultErrorCode.ChainNotAllowed, 'PQ Lab is testnet-only'));
    return;
  }
  let result;
  try {
    result = await runPqLab(keyring, req.accountIndex, Date.now());
  } catch {
    post(errorResponse(req.id, VaultErrorCode.SignFailed, 'could not run the PQ demonstration'));
    return;
  }
  session.touch(Date.now()); // user-initiated op — a legitimate idle reset
  rearmIdleTimer();
  post({
    id: req.id,
    kind: 'PQ_DEMO',
    chainId: result.chainId,
    message: result.message,
    digest: result.digest,
    // Copied because the response type is mutable; the schema re-validates it on arrival anyway.
    bundle: [...result.bundle],
  });
}

/** Best-effort id extraction for error responses when the frame is malformed. */
function extractId(raw: unknown): string {
  if (raw !== null && typeof raw === 'object' && 'id' in raw) {
    const value = (raw as { id: unknown }).id;
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return 'unknown';
}

self.onmessage = (event: MessageEvent): void => {
  let req: VaultRequest;
  try {
    req = parseVaultRequest(event.data);
  } catch (err) {
    post(
      errorResponse(
        extractId(event.data),
        VaultErrorCode.MalformedRequest,
        err instanceof VaultProtocolError ? err.message : 'invalid frame',
      ),
    );
    return;
  }

  switch (req.kind) {
    // Async crypto ops (Argon2id / BIP-39) — handled here because they touch key material.
    case 'GENERATE':
      void handleGenerate(req);
      return;
    case 'IMPORT':
      void handleImport(req);
      return;
    case 'UNLOCK':
      void handleUnlock(req);
      return;
    case 'SIGN_TX':
      void handleSignTx(req);
      return;
    case 'PQ_DEMO':
      void handlePqDemo(req);
      return;
    // Onboarding ops — synchronous, but keyring-aware, so they stay in the worker too.
    case 'REVEAL':
      handleReveal(req);
      return;
    case 'VERIFY_BACKUP':
      handleVerifyBackup(req);
      return;
    case 'CHECK_PHRASE':
      handleCheckPhrase(req);
      return;
    default:
      // Pure lifecycle messages (INIT/PING/STATUS/LOCK) — no key material.
      post(handleVaultRequest(session, req, Date.now()));
      syncKeyringToLock();
      rearmIdleTimer();
  }
};
