/**
 * DEV DEMO popup (task 1.3): passkey-first auth over the real crypto path.
 * Create → register passkey (+ PRF wrap when supported) → seal → persist.
 * Reopen → vault is LOCKED → passkey tap unlocks → same address. Cancel/no-PRF →
 * passphrase fallback (phases.md 1.3.4.2).
 *
 * 🔒 The passphrase lives ONLY in transient component state (never the zustand store),
 * and the PRF key handle is never held in React state at all — it is created inside the
 * click handler and handed straight to the worker. The popup never sees key material.
 * Real onboarding UX (mnemonic display, backup quiz) is task 1.4.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { VaultClient } from './vault/client';
import { ChromeStorageAdapter } from './vault/storage';
import { useUiStore } from './state/store';
import type { PrfEnrollment } from '@qnovaa/core';
import {
  PasskeyError,
  assertPasskeyGate,
  enrollment,
  evaluatePrf,
  isPasskeyAvailable,
  newPrfSalt,
  prfCredential,
  registerPasskey,
  type PasskeyMeta,
} from './auth/webauthn';

/** Maps a passkey failure to a user-facing line. 🔒 Never surfaces a raw error. */
function passkeyNotice(err: unknown): string {
  if (err instanceof PasskeyError) {
    switch (err.code) {
      case 'CANCELLED':
        return 'passkey cancelled — use your passphrase';
      case 'NO_PRF':
        return 'this authenticator has no PRF — use your passphrase';
      case 'UNSUPPORTED':
        return 'no passkey on this device — use your passphrase';
      default:
        return 'passkey failed — use your passphrase';
    }
  }
  return 'operation failed';
}

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const { workerRoundtrip, locked, address, notice } = useUiStore();
  const { setRoundtrip, setLocked, setAddress, setNotice } = useUiStore();
  const clientRef = useRef<VaultClient | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [hasVault, setHasVault] = useState(false);
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
  const [canUsePasskey, setCanUsePasskey] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const client = new VaultClient(new ChromeStorageAdapter());
    clientRef.current = client;
    const off = client.onAutoLock(() => {
      setLocked(true);
      setAddress(null);
    });
    void (async () => {
      try {
        await client.init();
        setRoundtrip((await client.ping()) ? 'ok' : 'fail');
        // 🔒 After INIT the vault is LOCKED — the 1.1 stand-in that unlocked for free is gone.
        setLocked((await client.status()).locked);
        setHasVault(await client.hasVault());
        setPasskey(await client.loadPasskey());
        setCanUsePasskey(await isPasskeyAvailable());
      } catch {
        setRoundtrip('fail');
      }
    })();
    return () => {
      off();
      client.terminate();
      clientRef.current = null;
    };
  }, [setRoundtrip, setLocked, setAddress]);

  const run = useCallback(
    async (action: (client: VaultClient) => Promise<void>): Promise<void> => {
      const client = clientRef.current;
      if (!client || busy) {
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        await action(client);
      } catch (err) {
        setNotice(passkeyNotice(err));
      } finally {
        setPassphrase(''); // 🔒 clear the transient passphrase either way
        setBusy(false);
      }
    },
    [busy, setNotice],
  );

  /**
   * Enrols a passkey and evaluates its PRF, returning the wrap material (or null).
   * 🔒 The credential metadata is persisted the INSTANT `create()` succeeds — a passkey
   * cannot be deleted programmatically, so if we lost track of it here, every retry would
   * strand another orphan credential on the authenticator. An existing credential is
   * therefore REUSED rather than re-created.
   */
  const enrolPasskey = useCallback(
    async (client: VaultClient): Promise<PrfEnrollment | undefined> => {
      if (!canUsePasskey) {
        return undefined;
      }
      const salt = newPrfSalt();
      let meta = passkey;
      let key: CryptoKey | null = null;

      if (!meta) {
        const registration = await registerPasskey(salt);
        meta = registration.meta;
        key = registration.key; // non-null iff create() already returned PRF results
        await client.savePasskey(meta); // 🔒 orphan guard — before anything else can fail
        setPasskey(meta);
      }
      if (!meta.prfSupported) {
        return undefined; // passkey works, no PRF → 1.3.3 passphrase fallback
      }
      key ??= await evaluatePrf(meta.credentialId, salt); // the second tap
      return enrollment(meta, salt, key);
    },
    [canUsePasskey, passkey],
  );

  /**
   * Create: the passphrase wrap is ALWAYS written; the passkey adds a second wrap when the
   * authenticator supports PRF. Cancelling the passkey is safe — you get a passphrase-only
   * vault (the 1.3.3 fallback), never a broken one.
   */
  const onCreate = (): Promise<void> =>
    run(async (client) => {
      let prf: PrfEnrollment | undefined;
      try {
        prf = await enrolPasskey(client);
      } catch {
        prf = undefined; // cancelled / unsupported → passphrase-only vault
      }
      setAddress((await client.generate(passphrase, prf)).address);
      setLocked(false);
      setHasVault(true);
      setNotice(prf ? 'wallet created — passkey enrolled' : 'wallet created — passphrase only');
    });

  /** Unlock with the passkey (decision B: one tap, every popup open). */
  const onUnlockPasskey = (): Promise<void> =>
    run(async (client) => {
      if (!passkey) {
        throw new PasskeyError('UNSUPPORTED', 'no passkey enrolled');
      }
      const salt = await client.prfSaltFor(passkey.credentialId);
      if (salt === null) {
        throw new PasskeyError('NO_PRF', 'no PRF wrap for this vault');
      }
      const credential = await prfCredential(passkey.credentialId, salt);
      setAddress((await client.unlock(credential)).address);
      setLocked(false);
      setNotice('unlocked with passkey');
    });

  /**
   * Fallback: Argon2id(passphrase) — always available (phases.md 1.3.3).
   * When a passkey exists but cannot do PRF, phases.md 1.3.3.1 puts an assertion in front of
   * the passphrase. 🔒 That gate is UX only — the worker never verifies the assertion, so the
   * real protection on this path is Argon2id. See webauthn.ts `assertPasskeyGate`.
   */
  const onUnlockPassphrase = (): Promise<void> =>
    run(async (client) => {
      if (passkey && !passkey.prfSupported) {
        await assertPasskeyGate(passkey.credentialId);
      }
      setAddress((await client.unlock({ kind: 'pass', passphrase })).address);
      setLocked(false);
      setNotice('unlocked with passphrase');
    });

  const onLock = (): Promise<void> =>
    run(async (client) => {
      await client.lock();
      setAddress(null);
      setLocked(true);
      setNotice('locked');
    });

  const roundtripText =
    workerRoundtrip === 'ok'
      ? 'worker round-trip OK'
      : workerRoundtrip === 'fail'
        ? 'worker round-trip FAILED'
        : 'contacting worker…';

  const canPasskeyUnlock = hasVault && locked && passkey !== null && passkey.prfSupported;

  return (
    <main style={{ minWidth: 340, padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 18 }}>QNovaa — scaffold OK</h1>
      <p>v{version}</p>
      <p data-testid="roundtrip">{roundtripText}</p>
      <p data-testid="lockstate">vault: {locked ? 'locked' : 'unlocked'}</p>
      <p style={{ color: '#666', fontSize: 12 }}>
        passkey: {passkey ? (passkey.prfSupported ? 'enrolled (PRF)' : 'enrolled (no PRF)') : 'none'}
      </p>

      {canPasskeyUnlock && (
        <button
          data-testid="unlock-passkey"
          type="button"
          disabled={busy}
          onClick={() => void onUnlockPasskey()}
          style={{ width: '100%', marginBottom: 8, padding: 6 }}
        >
          Unlock with passkey
        </button>
      )}

      <input
        data-testid="passphrase"
        type="password"
        placeholder="passphrase"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', marginBottom: 8 }}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!hasVault && (
          <button data-testid="create" type="button" disabled={busy || !passphrase} onClick={() => void onCreate()}>
            Create wallet
          </button>
        )}
        {hasVault && locked && (
          <button
            data-testid="unlock-passphrase"
            type="button"
            disabled={busy || !passphrase}
            onClick={() => void onUnlockPassphrase()}
          >
            Unlock with passphrase
          </button>
        )}
        <button data-testid="lock" type="button" disabled={busy || locked} onClick={() => void onLock()}>
          Lock now
        </button>
      </div>
      {address && (
        <p data-testid="address" style={{ wordBreak: 'break-all', marginTop: 8 }}>
          {address}
        </p>
      )}
      {notice && <p data-testid="notice" style={{ color: '#666' }}>{notice}</p>}
    </main>
  );
}
