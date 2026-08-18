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
import type { AccountInfo } from './vault/client';
import { isPasskeyAvailable, type PasskeyMeta } from './auth/webauthn';
import { UnlockScreen } from './wallet/UnlockScreen';
import { WalletScreen } from './wallet/WalletScreen';
import { ReceiveScreen } from './wallet/ReceiveScreen';
import { SendFlow } from './wallet/SendFlow';
import { ActivityScreen } from './wallet/ActivityScreen';
import { SettingsScreen } from './settings/SettingsScreen';
import { PqLabScreen } from './labs/PqLabScreen';
import { readNetwork, type ActiveChainId } from './settings/network';
import { chainConfig, providerFor } from '../config/chains';
import { Button, Notice, Screen } from './ui';

type Route =
  | 'loading'
  | 'welcome'
  | 'locked'
  | 'wallet'
  | 'receive'
  | 'send'
  | 'activity'
  | 'settings'
  | 'pqlab';

/** Opens the full-tab onboarding page. 🔒 `chrome.tabs.create` needs no permission. */
function openOnboarding(): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
}

export function App(): ReactElement {
  const version = chrome.runtime.getManifest().version;
  const { address, descriptor, notice, workerRoundtrip } = useUiStore();
  const { setAccount, setLocked, setNotice, setRoundtrip } = useUiStore();

  const clientRef = useRef<VaultClient | null>(null);
  // One storage adapter, shared by the client and the pending-tx ledger. 🔒 Public data only.
  const storageRef = useRef<ChromeStorageAdapter>(new ChromeStorageAdapter());
  const [route, setRoute] = useState<Route>('loading');
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
  const [backupVerified, setBackupVerified] = useState(false);
  // 🔒 The active chain. Initialised to TESTNET and only ever moved by an explicit, confirmed user
  // choice (ADR-019). Every screen below reads it from here — this is the single injection point.
  const [chainId, setChainId] = useState<ActiveChainId>(97);

  useEffect(() => {
    void readNetwork(storageRef.current).then(setChainId);
  }, []);

  useEffect(() => {
    const client = new VaultClient(storageRef.current);
    clientRef.current = client;
    const off = client.onAutoLock(() => {
      setLocked(true);
      setAccount(null, null);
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
  }, [setAccount, setLocked, setNotice, setRoundtrip]);

  const onUnlocked = useCallback(
    (account: AccountInfo): void => {
      setAccount(account.address, account.descriptor);
      setLocked(false);
      setNotice(null);
      setRoute('wallet');
    },
    [setAccount, setLocked, setNotice],
  );

  const onLock = useCallback((): void => {
    void clientRef.current?.lock();
    setAccount(null, null);
    setLocked(true);
    setRoute('locked');
  }, [setAccount, setLocked]);

  const onWiped = useCallback((): void => {
    setAccount(null, null);
    setLocked(true);
    setPasskey(null);
    setBackupVerified(false);
    setNotice(null);
    setRoute('welcome');
  }, [setAccount, setLocked, setNotice]);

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
        storage={storageRef.current}
        address={address}
        backupVerified={backupVerified}
        activeChainId={chainId}
        onReceive={() => setRoute('receive')}
        onSend={() => setRoute('send')}
        onActivity={() => setRoute('activity')}
        onSettings={() => setRoute('settings')}
        onPqLab={() => setRoute('pqlab')}
        onLock={onLock}
        onWiped={onWiped}
      />
    );
  }

  if (route === 'activity' && address !== null) {
    // Activity is multi-chain (1.5.10) — it self-sources DISPLAY_CHAINS, so no single-chain props.
    return (
      <ActivityScreen
        storage={storageRef.current}
        providerFor={providerFor}
        address={address}
        onBack={() => setRoute('wallet')}
        onSettings={() => setRoute('settings')}
        onTokens={() => setRoute('wallet')}
        onPqLab={() => setRoute('pqlab')}
      />
    );
  }

  // 🔒 PQ Lab (ADR-022). Guarded on `address !== null` like receive/send — not because it needs an
  // address (it deliberately has none) but so it is unreachable before a vault exists.
  if (route === 'pqlab' && address !== null) {
    return (
      <PqLabScreen
        onRun={() => client.runPqLab(0)}
        onBack={() => setRoute('wallet')}
        onTokens={() => setRoute('wallet')}
        onActivity={() => setRoute('activity')}
      />
    );
  }

  if (route === 'settings') {
    return (
      <SettingsScreen
        storage={storageRef.current}
        activeChainId={chainId}
        onNetworkChange={setChainId}
        onBack={() => setRoute('wallet')}
      />
    );
  }

  if (route === 'receive' && address !== null) {
    return (
      <ReceiveScreen
        address={address}
        descriptor={descriptor ?? '01000000'}
        networkName={chainConfig(chainId).name}
        onBack={() => setRoute('wallet')}
      />
    );
  }

  if (route === 'send' && address !== null) {
    const chain = chainConfig(chainId);
    return (
      <SendFlow
        // 🔒 key={chainId} REMOUNTS on a network switch. SendFlow seeds its curated-token list in
        // a `useState` initialiser, which never re-runs — without this, mainnet's QNC/USDT chips
        // would linger onto testnet where those addresses are meaningless. SECURITY.md §3 calls a
        // wrong token address a fund-loss bug. Do not "optimise" this key away.
        key={chainId}
        client={client}
        rpc={providerFor(chainId)}
        storage={storageRef.current}
        from={address}
        chainId={chainId}
        networkName={chain.name}
        nativeSymbol={chain.nativeSymbol}
        explorerUrl={chain.explorerUrl}
        onBack={() => setRoute('wallet')}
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
