/**
 * VaultClient — popup-side transport to the crypto worker (architecture.md §2, ADR-001).
 * Spawns the module worker, correlates responses by `id`, enforces a per-request
 * timeout, and validates every inbound frame. UI ONLY — holds zero secrets.
 * 🔒 request ids use crypto.randomUUID() (CSPRNG), never Math.random.
 */
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  parseVaultMessage,
  type PrfEnrollment,
  type SignedTx,
  type StorageAdapter,
  type TxIntent,
  type VaultCredential,
  type VaultEnvelopeV1,
  type VaultRequest,
  type VaultResponse,
} from '@qnovaa/core';
import type { PasskeyMeta } from '../auth/webauthn';

/**
 * The PQ Lab result as it arrives on the wire (ADR-022). Derived from the response union rather
 * than imported from `@qnovaa/core/crypto` — that entry is worker-only and ESLint-banned here, and
 * the wire shape is the only shape the popup is entitled to see anyway.
 */
export type PqLabDemo = Omit<Extract<VaultResponse, { kind: 'PQ_DEMO' }>, 'id' | 'kind'>;
/** One signature in the PQ Lab bundle. */
export type PqLabDemoEntry = PqLabDemo['bundle'][number];

interface Pending {
  readonly resolve: (res: VaultResponse) => void;
  readonly reject: (err: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Called when the worker auto-locks after idle. */
export type AutoLockListener = () => void;

/** Public account info returned to the UI (never key material). */
export interface AccountInfo {
  readonly address: string;
  readonly descriptor: string;
}

/**
 * A freshly created wallet, NOT yet on disk. The envelope is ciphertext, so holding it in
 * popup memory is safe — it is committed only once the backup quiz passes (task 1.4.2.3).
 */
export interface CreatedWallet extends AccountInfo {
  readonly envelope: VaultEnvelopeV1;
}

/** storage key for the encrypted vault envelope (ciphertext only). */
const VAULT_STORAGE_KEY = 'qnovaa.vault.envelope.v1';

/**
 * Which default-network REGIME this profile's wallet was set up under (ADR-027, task 1.10.1).
 *
 * 🔒 WHY THIS IS NOT "does a vault exist?". That was the first implementation and it was WRONG in
 * the one way that mattered: onboarding writes the envelope BEFORE the wallet screen ever calls
 * `readNetwork`, so by the time anyone asks, a user who installed thirty seconds ago is
 * indistinguishable from a v0.1.2 upgrade — both have a vault. Every user therefore resolved to the
 * legacy testnet fallback and ADR-027 shipped with no observable effect at all. The distinction has
 * to be captured when the wallet is CREATED, which is the one moment the two genuinely differ.
 *
 * 🔒 THE MARKER LIVES IN THE EXISTING META BLOB, and that is deliberate. `qnovaa.vault.meta.v1` is
 * already written by `commit()`, so recording the era adds NO new storage key — which keeps
 * `webauthn.spec.ts`'s exact-at-rest-key-set assertion true without editing a security test to suit
 * new code. Storing a separate network key at onboarding would have widened that set.
 *
 * 🔒 FAILS TOWARD THE SAFE CHAIN. Only an explicit `v2` marker earns mainnet. A vault whose meta is
 * missing, corrupt, or simply older than this field is treated as `legacy` → testnet, so a v0.1.2
 * user upgrading in place is never silently moved onto real money by a parse failure.
 *
 * Reads public metadata and ciphertext PRESENCE only — never decrypts, never touches the worker.
 */
export type InstallEra = 'fresh' | 'v2' | 'legacy';

/** Marks a vault as set up under the mainnet-default regime. Absent on every v0.1.2 wallet. */
const NET_ERA_V2 = 'v2';

export async function readInstallEra(storage: StorageAdapter): Promise<InstallEra> {
  // No envelope at all: nothing has been set up here, so there is nothing to move and no
  // preference to respect. This is the genuinely fresh profile.
  if ((await storage.get(VAULT_STORAGE_KEY)) === null) {
    return 'fresh';
  }
  const raw = await storage.get(META_STORAGE_KEY);
  if (raw === null) {
    return 'legacy';
  }
  try {
    const meta = JSON.parse(raw) as { netEra?: unknown };
    // 🔒 Strict equality against the literal, never a truthiness check: any other value — a
    // tampered blob, a future marker this build does not understand — must read as legacy.
    return meta.netEra === NET_ERA_V2 ? 'v2' : 'legacy';
  } catch {
    return 'legacy';
  }
}
/** storage key for PUBLIC passkey metadata — {credentialId, prfSupported}. 🔒 No secrets. */
const PASSKEY_STORAGE_KEY = 'qnovaa.auth.credential.v1';
/** storage key for PUBLIC vault metadata — {backupVerified}. 🔒 No secrets. */
const META_STORAGE_KEY = 'qnovaa.vault.meta.v1';
/** Crypto ops (Argon2id) need more headroom than a plain round-trip. */
const CRYPTO_TIMEOUT_MS = 30_000;
/** A passkey tap blocks on a human — the OS prompt has no deadline we control. */
const PASSKEY_TIMEOUT_MS = 120_000;

export class VaultClient {
  private readonly worker: Worker;
  private readonly pending = new Map<string, Pending>();
  private readonly autoLockListeners = new Set<AutoLockListener>();

  constructor(private readonly storage: StorageAdapter) {
    this.worker = new Worker(new URL('../../worker/crypto.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event: MessageEvent): void => {
      this.onMessage(event.data);
    };
    this.worker.onerror = (): void => {
      this.failAll(new Error('vault worker error'));
    };
    // 🔒 best-effort lock on popup close (the worker also dies with the popup,
    // dropping keys — this is belt-and-suspenders; rules.md, ADR-001).
    globalThis.addEventListener('beforeunload', this.onBeforeUnload);
  }

  private readonly onBeforeUnload = (): void => {
    try {
      this.worker.postMessage({ id: 'beforeunload', kind: 'LOCK' } satisfies VaultRequest);
    } catch {
      // worker may already be gone — nothing to do
    }
  };

  /** Subscribe to auto-lock events; returns an unsubscribe fn. */
  onAutoLock(listener: AutoLockListener): () => void {
    this.autoLockListeners.add(listener);
    return () => this.autoLockListeners.delete(listener);
  }

  /** Configure + activate the worker session (1.1 lifecycle stand-in). */
  async init(opts?: { idleLockMs?: number }): Promise<void> {
    const idleLockMs = opts?.idleLockMs;
    const req: VaultRequest =
      idleLockMs !== undefined
        ? { id: newId(), kind: 'INIT', idleLockMs }
        : { id: newId(), kind: 'INIT' };
    this.expect(await this.send(req), 'READY');
  }

  /** Round-trip liveness check → true on PONG. */
  async ping(): Promise<boolean> {
    return this.expect(await this.send({ id: newId(), kind: 'PING' }), 'PONG').kind === 'PONG';
  }

  /** Read the worker lock state. */
  async status(): Promise<{ locked: boolean; idleLockMs: number }> {
    const res = this.expect(await this.send({ id: newId(), kind: 'STATUS' }), 'STATUS');
    return { locked: res.locked, idleLockMs: res.idleLockMs };
  }

  /** Explicitly lock (zeroizes worker secrets). */
  async lock(): Promise<void> {
    this.expect(await this.send({ id: newId(), kind: 'LOCK' }), 'LOCKED');
  }

  /** True if an encrypted vault is already persisted. */
  async hasVault(): Promise<boolean> {
    return (await this.storage.get(VAULT_STORAGE_KEY)) !== null;
  }

  /** Reads the persisted envelope (ciphertext — safe on the main thread). */
  async loadEnvelope(): Promise<VaultEnvelopeV1 | null> {
    const raw = await this.storage.get(VAULT_STORAGE_KEY);
    return raw === null ? null : (JSON.parse(raw) as VaultEnvelopeV1);
  }

  /** Public passkey metadata, or null if no passkey was ever enrolled. */
  async loadPasskey(): Promise<PasskeyMeta | null> {
    const raw = await this.storage.get(PASSKEY_STORAGE_KEY);
    return raw === null ? null : (JSON.parse(raw) as PasskeyMeta);
  }

  /** 🔒 Persists PUBLIC passkey metadata only — credentialId + a support flag. */
  async savePasskey(meta: PasskeyMeta): Promise<void> {
    await this.storage.set(PASSKEY_STORAGE_KEY, JSON.stringify(meta));
  }

  /**
   * The public PRF salt for this vault, read back from the envelope's prf wrap.
   * Needed to re-evaluate the PRF at unlock. Null when no passkey wrap exists.
   */
  async prfSaltFor(credentialId: string): Promise<string | null> {
    const envelope = await this.loadEnvelope();
    const wrap = envelope?.wraps.find(
      (w) => w.kind === 'prf' && w.credentialId === credentialId,
    );
    return wrap?.kind === 'prf' ? wrap.prfSalt : null;
  }

  /** True once the mnemonic has been written down and quizzed (task 1.4.2.3). */
  async isBackupVerified(): Promise<boolean> {
    const raw = await this.storage.get(META_STORAGE_KEY);
    return raw !== null && (JSON.parse(raw) as { backupVerified?: boolean }).backupVerified === true;
  }

  /**
   * Creates a wallet in the worker. 🔒 The envelope is NOT persisted here (task 1.4.2.3):
   * it is returned as ciphertext and held in popup memory until the backup quiz passes.
   * If the user walks away mid-onboarding, nothing reaches disk — no un-backed-up wallet
   * can ever exist on the device.
   * `passphrase` is always required: a passkey ADDS a wrap, it never replaces the passphrase.
   */
  async generate(passphrase: string, prf?: PrfEnrollment): Promise<CreatedWallet> {
    const req: VaultRequest =
      prf === undefined
        ? { id: newId(), kind: 'GENERATE', passphrase }
        : { id: newId(), kind: 'GENERATE', passphrase, prf };
    const res = this.expect(await this.send(req, CRYPTO_TIMEOUT_MS), 'GENERATED');
    return { address: res.address, descriptor: res.descriptor, envelope: res.envelope };
  }

  /**
   * Imports an existing wallet. Backup is implied (the user already has the phrase), so the
   * envelope IS persisted immediately and `backupVerified` is set.
   */
  async importWallet(
    phrase: string,
    passphrase: string,
    prf?: PrfEnrollment,
  ): Promise<AccountInfo> {
    const req: VaultRequest =
      prf === undefined
        ? { id: newId(), kind: 'IMPORT', phrase, passphrase }
        : { id: newId(), kind: 'IMPORT', phrase, passphrase, prf };
    const res = this.expect(await this.send(req, CRYPTO_TIMEOUT_MS), 'GENERATED');
    await this.commit(res.envelope);
    return { address: res.address, descriptor: res.descriptor };
  }

  /**
   * Signs a transaction in the worker (task 1.5.3). 🔒 The worker enforces the chain allowlist and
   * rejects non-BSC chains — this method just carries the intent in and the signed rawTx out (both
   * public). Throws with the typed reason on refusal.
   */
  async signTx(accountIndex: number, intent: TxIntent): Promise<SignedTx> {
    const res = this.expect(
      await this.send({ id: newId(), kind: 'SIGN_TX', accountIndex, intent }, CRYPTO_TIMEOUT_MS),
      'SIGNED',
    );
    return { rawTx: res.rawTx, hash: res.hash };
  }

  /**
   * Runs the PQ Lab demonstration in the worker (ADR-022, phases.md 1.9.5).
   *
   * 🔒 Note what this method does NOT take: no message, no digest, no chainId. The worker composes
   * the signed message itself, so the popup cannot use this as a signing oracle. Everything that
   * comes back is public — signatures, a public key, and a hash of a string in the same frame.
   */
  async runPqLab(accountIndex: number): Promise<PqLabDemo> {
    const res = this.expect(
      await this.send({ id: newId(), kind: 'PQ_DEMO', accountIndex }, CRYPTO_TIMEOUT_MS),
      'PQ_DEMO',
    );
    return { chainId: res.chainId, message: res.message, digest: res.digest, bundle: res.bundle };
  }

  /**
   * ⚠️🔒 Spends the ONE-TIME mnemonic grant (task 1.4.2.1). The worker refuses a second call.
   * The caller MUST render these words transiently and never store, log, or copy them.
   */
  async revealMnemonic(): Promise<readonly string[]> {
    return this.expect(await this.send({ id: newId(), kind: 'REVEAL' }), 'MNEMONIC').words;
  }

  /** 🔒 Submits quiz answers; the WORKER grades them. We only ever learn pass/fail. */
  async verifyBackup(answers: readonly { index: number; word: string }[]): Promise<boolean> {
    const req: VaultRequest = { id: newId(), kind: 'VERIFY_BACKUP', answers: [...answers] };
    return this.expect(await this.send(req), 'BACKUP').ok;
  }

  /** Per-word BIP-39 validation for the import UI — the wordlist stays in the worker. */
  async checkPhrase(words: readonly string[]): Promise<{ wordValid: boolean[]; checksumOk: boolean }> {
    const req: VaultRequest = { id: newId(), kind: 'CHECK_PHRASE', words: [...words] };
    const res = this.expect(await this.send(req), 'PHRASE_CHECK');
    return { wordValid: res.wordValid, checksumOk: res.checksumOk };
  }

  /**
   * Writes the vault to disk and marks it backed up. 🔒 This is the ONLY place the envelope
   * is persisted for a newly-created wallet, and it runs only after the quiz passes.
   *
   * 🔒 It is also where the default-network ERA is stamped (ADR-027, task 1.10.1). Both onboarding
   * paths funnel through here — `CreateFlow` calls it directly, `ImportFlow` via `importWallet` —
   * so any wallet set up under this build is marked `v2` and lands on mainnet. Founder decision
   * 2026-08-18: an IMPORT counts too. Someone restoring a phrase onto a fresh install has no prior
   * preference on this device and is the most likely to already hold funds, so showing them `0.0`
   * on a worthless chain is the exact confusion ADR-027 exists to end.
   *
   * 🔒 A v0.1.2 wallet upgrading IN PLACE never runs this again, so its meta keeps no `netEra` and
   * it stays on testnet — the "never silently moved" promise, preserved by construction rather
   * than by a version check that could drift.
   */
  async commit(envelope: VaultEnvelopeV1): Promise<void> {
    await this.storage.set(VAULT_STORAGE_KEY, JSON.stringify(envelope));
    await this.storage.set(
      META_STORAGE_KEY,
      JSON.stringify({ backupVerified: true, netEra: NET_ERA_V2 }),
    );
  }

  /** 🔒 Wipes everything (task 1.4.4): ciphertext envelope, vault meta, credential meta. */
  async wipe(): Promise<void> {
    await this.storage.remove(VAULT_STORAGE_KEY);
    await this.storage.remove(META_STORAGE_KEY);
    await this.storage.remove(PASSKEY_STORAGE_KEY);
  }

  /** Loads the persisted envelope and unlocks it with either credential kind. */
  async unlock(credential: VaultCredential): Promise<AccountInfo> {
    const envelope = await this.loadEnvelope();
    if (envelope === null) {
      throw new Error('no vault to unlock');
    }
    const res = this.expect(
      await this.send(
        { id: newId(), kind: 'UNLOCK', credential, envelope },
        credential.kind === 'prf' ? PASSKEY_TIMEOUT_MS : CRYPTO_TIMEOUT_MS,
      ),
      'UNLOCKED',
    );
    return { address: res.address, descriptor: res.descriptor };
  }

  /** Tear down the worker and reject any in-flight requests. */
  terminate(): void {
    globalThis.removeEventListener('beforeunload', this.onBeforeUnload);
    this.failAll(new Error('vault client terminated'));
    this.worker.terminate();
  }

  private onMessage(raw: unknown): void {
    let msg;
    try {
      msg = parseVaultMessage(raw);
    } catch {
      return; // drop frames that fail validation — never act on them
    }
    if ('type' in msg) {
      if (msg.type === 'AUTO_LOCKED') {
        for (const listener of this.autoLockListeners) listener();
      }
      return;
    }
    const entry = this.pending.get(msg.id);
    if (!entry) {
      return;
    }
    clearTimeout(entry.timer);
    this.pending.delete(msg.id);
    entry.resolve(msg);
  }

  private send(req: VaultRequest, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<VaultResponse> {
    return new Promise<VaultResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req.id);
        reject(new Error(`vault request ${req.kind} timed out`));
      }, timeoutMs);
      this.pending.set(req.id, { resolve, reject, timer });
      this.worker.postMessage(req);
    });
  }

  private expect<K extends VaultResponse['kind']>(
    res: VaultResponse,
    kind: K,
  ): Extract<VaultResponse, { kind: K }> {
    if (res.kind !== kind) {
      const detail = res.kind === 'ERROR' ? `${res.code}: ${res.message}` : res.kind;
      throw new Error(`vault: expected ${kind}, got ${detail}`);
    }
    return res as Extract<VaultResponse, { kind: K }>;
  }

  private failAll(err: Error): void {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }
}

function newId(): string {
  return crypto.randomUUID();
}
