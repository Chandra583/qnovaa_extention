/**
 * Popup router (phases.md 1.4.1): Welcome → Create | Import, then Unlock → Wallet.
 * A tiny state machine rather than a router library — 🔒 no new dependency, and nothing
 * third-party runs on a surface that can hold an unlocked vault (rules.md §1).
 *
 * 🔒 The zustand store holds PUBLIC data only (address, lock state, notices). The mnemonic,
 * the passphrase, and the PRF key handle never enter it — they live in transient component
 * state inside the flow that needs them, and are wiped when it ends.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { PrfEnrollment } from '@qnovaa/core';
import { VaultClient } from './vault/client';
import { ChromeStorageAdapter } from './vault/storage';
import { useUiStore } from './state/store';
import {
  enrollment,
  evaluatePrf,
  isPasskeyAvailable,
  newPrfSalt,
  registerPasskey,
  type PasskeyMeta,
} from './auth/webauthn';
import { CreateFlow } from './onboarding/CreateFlow';
import { ImportFlow } from './onboarding/ImportFlow';
import { UnlockScreen } from './wallet/UnlockScreen';
import { WalletScreen } from './wallet/WalletScreen';
import { Button, Notice, Screen } from './ui';

type Route = 'loading' | 'welcome' | 'create' | 'import' | 'locked' | 'wallet';

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const { address, notice, workerRoundtrip } = useUiStore();
  const { setAddress, setLocked, setNotice, setRoundtrip } = useUiStore();

  const clientRef = useRef<VaultClient | null>(null);
  const [route, setRoute] = useState<Route>('loading');
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
  const [canUsePasskey, setCanUsePasskey] = useState(false);
  const [backupVerified, setBackupVerified] = useState(false);

  useEffect(() => {
    const client = new VaultClient(new ChromeStorageAdapter());
    clientRef.current = client;
    const off = client.onAutoLock(() => {
      setLocked(true);
      setAddress(null);
      setRoute('locked');
    });
    void (async () => {
      try {
        await client.init();
        setRoundtrip((await client.ping()) ? 'ok' : 'fail');
        // 🔒 After INIT the vault is LOCKED — there is no free unlock (task 1.3).
        setLocked((await client.status()).locked);
        setPasskey(await client.loadPasskey());
        setCanUsePasskey(await isPasskeyAvailable());
        setBackupVerified(await client.isBackupVerified());
        setRoute((await client.hasVault()) ? 'locked' : 'welcome');
      } catch {
        setRoundtrip('fail');
        setNotice('could not start the vault worker');
        setRoute('welcome');
      }
    })();
    return () => {
      off();
      client.terminate();
      clientRef.current = null;
    };
  }, [setAddress, setLocked, setNotice, setRoundtrip]);

  /**
   * Enrols a passkey and evaluates its PRF (task 1.3). 🔒 Credential metadata is persisted the
   * INSTANT create() resolves: a passkey cannot be deleted, so losing track of one here would
   * strand an orphan on the authenticator with every retry. An existing credential is reused.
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
        return undefined; // passkey works, no PRF → passphrase fallback (1.3.3)
      }
      key ??= await evaluatePrf(meta.credentialId, salt);
      return enrollment(meta, salt, key);
    },
    [canUsePasskey, passkey],
  );

  const onOnboarded = useCallback(
    (addr: string): void => {
      setAddress(addr);
      setLocked(false);
      setBackupVerified(true);
      setNotice(null);
      setRoute('wallet');
    },
    [setAddress, setLocked, setNotice],
  );

  const onUnlocked = useCallback(
    (addr: string): void => {
      setAddress(addr);
      setLocked(false);
      setNotice(null);
      setRoute('wallet');
    },
    [setAddress, setLocked, setNotice],
  );

  const onLock = useCallback((): void => {
    void clientRef.current?.lock();
    setAddress(null);
    setLocked(true);
    setRoute('locked');
  }, [setAddress, setLocked]);

  const onWiped = useCallback((): void => {
    setAddress(null);
    setLocked(true);
    setPasskey(null);
    setBackupVerified(false);
    setNotice('wallet erased');
    setRoute('welcome');
  }, [setAddress, setLocked, setNotice]);

  const client = clientRef.current;
  if (route === 'loading' || !client) {
    return (
      <Screen>
        <p data-testid="roundtrip" className="faint">
          Starting the vault…
        </p>
      </Screen>
    );
  }

  if (route === 'create') {
    return (
      <CreateFlow
        client={client}
        enrolPasskey={enrolPasskey}
        onDone={onOnboarded}
        onCancel={() => setRoute('welcome')}
      />
    );
  }

  if (route === 'import') {
    return (
      <ImportFlow
        client={client}
        enrolPasskey={enrolPasskey}
        onDone={onOnboarded}
        onCancel={() => setRoute('welcome')}
      />
    );
  }

  if (route === 'locked') {
    return (
      <UnlockScreen
        client={client}
        passkey={passkey}
        onUnlocked={onUnlocked}
        onReset={onWiped}
        notice={notice}
        setNotice={setNotice}
      />
    );
  }

  if (route === 'wallet' && address !== null) {
    return (
      <WalletScreen
        client={client}
        address={address}
        backupVerified={backupVerified}
        onLock={onLock}
        onWiped={onWiped}
      />
    );
  }

  return (
    <Screen
      meta={`v${version}`}
      title="A wallet built to outlive RSA"
      subtitle="Self-custody, passkey-first, and ready for post-quantum signatures."
      footer={
        // Diagnostics belong in the footer, not the headline. It was a headline because this
        // screen used to be a test rig; it is a product now.
        <p data-testid="roundtrip" className="faint">
          {workerRoundtrip === 'ok'
            ? 'worker round-trip OK'
            : workerRoundtrip === 'fail'
              ? 'worker round-trip FAILED'
              : 'contacting worker…'}
        </p>
      }
    >
      <div className="stack">
        <Button data-testid="goto-create" onClick={() => setRoute('create')}>
          Create a new wallet
        </Button>
        <Button data-testid="goto-import" variant="secondary" onClick={() => setRoute('import')}>
          Import an existing wallet
        </Button>
        <Notice text={notice} />
      </div>
    </Screen>
  );
}
