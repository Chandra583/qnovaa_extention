/**
 * VaultClient — popup-side transport to the crypto worker (architecture.md §2, ADR-001).
 * Spawns the module worker, correlates responses by `id`, enforces a per-request
 * timeout, and validates every inbound frame. UI ONLY — holds zero secrets.
 * 🔒 request ids use crypto.randomUUID() (CSPRNG), never Math.random.
 */
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  parseVaultMessage,
  type StorageAdapter,
  type VaultEnvelopeV1,
  type VaultRequest,
  type VaultResponse,
} from '@qnovaa/core';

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

/** storage key for the encrypted vault envelope (ciphertext only). */
const VAULT_STORAGE_KEY = 'qnovaa.vault.envelope.v1';
/** Crypto ops (Argon2id) need more headroom than a plain round-trip. */
const CRYPTO_TIMEOUT_MS = 30_000;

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

  /** Creates a wallet in the worker and persists the returned ciphertext envelope. */
  async generate(passphrase: string): Promise<AccountInfo> {
    const res = this.expect(
      await this.send({ id: newId(), kind: 'GENERATE', passphrase }, CRYPTO_TIMEOUT_MS),
      'GENERATED',
    );
    await this.storage.set(VAULT_STORAGE_KEY, JSON.stringify(res.envelope));
    return { address: res.address, descriptor: res.descriptor };
  }

  /** Loads the persisted envelope and unlocks it in the worker (wrong pass → throws). */
  async unlock(passphrase: string): Promise<AccountInfo> {
    const raw = await this.storage.get(VAULT_STORAGE_KEY);
    if (raw === null) {
      throw new Error('no vault to unlock');
    }
    const envelope = JSON.parse(raw) as VaultEnvelopeV1;
    const res = this.expect(
      await this.send({ id: newId(), kind: 'UNLOCK', passphrase, envelope }, CRYPTO_TIMEOUT_MS),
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
