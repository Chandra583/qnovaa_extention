/**
 * Popup router. The popup does what a popup should: unlock → wallet.
 *
 * 🔒 ONBOARDING IS NOT HERE ANY MORE, and that is a safety fix, not a layout preference. The
 * popup closes on focus loss, which kills the crypto worker — and during the recovery-phrase step
 * nothing is persisted yet (ADR-013), so a stray click destroyed the wallet outright. Onboarding
 * now runs in a full tab (`onboarding.html`, opened by the service worker on install, the way
 * MetaMask and Phantom do). A tab cannot be dismissed by a click elsewhere. It also stops Chrome
 * clipping the passkey dialog inside a 380px box (Bitwarden clients#4365).
 *
 * 🔒 The zustand store holds PUBLIC data only (address, lock state, notices). The mnemonic, the
 * passphrase, and the PRF key handle never enter it.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { VaultClient } from './vault/client';
import { ChromeStorageAdapter } from './vault/storage';
import { useUiStore } from './state/store';
import { isPasskeyAvailable, type PasskeyMeta } from './auth/webauthn';
import { UnlockScreen } from './wallet/UnlockScreen';
import { WalletScreen } from './wallet/WalletScreen';
import { Button, Notice, Screen } from './ui';

type Route = 'loading' | 'welcome' | 'locked' | 'wallet';

/** Opens the full-tab onboarding page. 🔒 `chrome.tabs.create` needs no permission. */
function openOnboarding(): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
}

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const { address, notice, workerRoundtrip } = useUiStore();
  const { setAddress, setLocked, setNotice, setRoundtrip } = useUiStore();

  const clientRef = useRef<VaultClient | null>(null);
  const [route, setRoute] = useState<Route>('loading');
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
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
        void isPasskeyAvailable(); // warm the platform check; the unlock screen reads meta
        setBackupVerified(await client.isBackupVerified());
        setRoute((await client.hasVault()) ? 'locked' : 'welcome');
      } catch {
        setRoundtrip('fail');
        setNotice('Could not start the vault worker.');
        setRoute('welcome');
      }
    })();
    return () => {
      off();
      client.terminate();
      clientRef.current = null;
    };
  }, [setAddress, setLocked, setNotice, setRoundtrip]);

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
    setNotice(null);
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

  // No wallet yet. The popup does NOT onboard — it hands off to the tab (see the file header).
  //
  // 🔒 COPY GUARDRAIL: "quantum-READY", never "quantum-proof". We ship ECDSA only — zero PQ
  // signing (rules.md §3; product.md §6, §9). Claiming immunity we do not have, on a product that
  // holds people's money, is what product.md §8 calls "a fireable offense for the brand".
  // "The wallet you won't have to abandon" IS true, and it is product.md §1's own one-liner.
  return (
    <Screen
      meta={`v${version}`}
      center
      eyebrow="The quantum-ready wallet"
      title="Your wallet has an expiry date."
      subtitle="This one doesn't. Set it up in a full tab — you'll need room, and a pen."
      footer={
        <p data-testid="roundtrip" className="faint">
          {workerRoundtrip === 'ok'
            ? 'worker round-trip OK'
            : workerRoundtrip === 'fail'
              ? 'worker round-trip FAILED'
              : 'contacting worker…'}
        </p>
      }
    >
      <div className="stack" style={{ width: '100%' }}>
        <Button data-testid="goto-onboarding" onClick={openOnboarding}>
          Get started
        </Button>
        <Notice text={notice} />
      </div>
    </Screen>
  );
}
