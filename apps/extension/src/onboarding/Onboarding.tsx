/**
 * Full-tab onboarding (opened by the service worker on install — the way MetaMask and Phantom
 * do it). 🔒 This is not cosmetic. In the 380px popup, clicking away CLOSES it, which kills the
 * crypto worker — and during the write-down step nothing is persisted yet (ADR-013), so the
 * wallet is simply gone. A tab cannot do that. It also stops Chrome clipping the passkey dialog
 * (Bitwarden clients#4365).
 *
 * The flows themselves (CreateFlow / ImportFlow) are REUSED verbatim — same VaultClient, same
 * worker, same guarantees: one-time mnemonic grant, worker-graded quiz, nothing on disk until it
 * passes. Only the host page changed.
 *
 * COPY. product.md §4.2/§10.5 is explicit: the user's fear is SEED LOSS, and "the quantum story
 * is the tie-breaker, not the hook." So the hero leads with key safety and lets post-quantum
 * close. 🔒 It never says "quantum-proof" — we ship ECDSA today, and §8 calls overclaiming "a
 * fireable offense for the brand." "One seed. Every era." is literally the architecture: one
 * master seed derives every future scheme's keys, so the phrase written today already backs up the
 * post-quantum accounts that don't exist yet (§6).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { type PrfEnrollment, decodeDescriptor, hexToBytes } from '@qnovaa/core';
import { VaultClient } from '../popup/vault/client';
import { ChromeStorageAdapter } from '../popup/vault/storage';
import { enrolPasskey } from '../popup/auth/enrol';
import { isPasskeyAvailable, type PasskeyMeta } from '../popup/auth/webauthn';
import { CreateFlow } from '../popup/onboarding/CreateFlow';
import { DerivationRail } from '../popup/onboarding/DerivationRail';
import { ImportFlow } from '../popup/onboarding/ImportFlow';
import { schemeLabel } from '../popup/schemes';
import { Badge, Button, Mark } from '../popup/ui';

type Route = 'welcome' | 'create' | 'import' | 'done';

/** The three things that are true TODAY. No forward-looking claims. */
const PROOFS = [
  {
    title: 'Passkey unlock',
    body: 'Your fingerprint, not a password. Nothing to forget, nothing to phish.',
  },
  {
    title: 'Verified backup',
    body: 'You must prove you saved your phrase before you can receive a single coin.',
  },
  {
    title: 'One seed, every era',
    body: 'The words you write down today already cover the post-quantum accounts you will need tomorrow.',
  },
];

export function Onboarding(): ReactElement {
  const clientRef = useRef<VaultClient | null>(null);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<Route>('welcome');
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
  const [available, setAvailable] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  /** The account's 4-byte descriptor, so the done screen can name the scheme rather than guess. */
  const [descriptor, setDescriptor] = useState<string | null>(null);
  /** How many words the phrase actually had — 24 for a new wallet, 12 or 24 for an import. */
  const [wordCount, setWordCount] = useState(24);

  useEffect(() => {
    const client = new VaultClient(new ChromeStorageAdapter());
    clientRef.current = client;
    void (async () => {
      try {
        await client.init();
        setPasskey(await client.loadPasskey());
        setAvailable(await isPasskeyAvailable());
      } finally {
        setReady(true);
      }
    })();
    return () => {
      client.terminate();
      clientRef.current = null;
    };
  }, []);

  const enrol = useCallback(
    (client: VaultClient): Promise<PrfEnrollment | undefined> =>
      enrolPasskey({ client, available, existing: passkey, onRegistered: setPasskey }),
    [available, passkey],
  );

  const onDone = useCallback((addr: string, desc: string, words: number): void => {
    setAddress(addr);
    setDescriptor(desc);
    // 🔒 A COUNT, not the words. The done screen states how many words the phrase had, and it was
    // previously hardcoded to 12 — wrong for every 24-word wallet, and wrong the other way for a
    // 12-word import. Taking it from the flow that just ran is the only way it stays true.
    setWordCount(words);
    setRoute('done');
  }, []);

  /**
   * Names the scheme that derived the address. Same decode-with-fallback shape as
   * `ReceiveScreen` — a malformed descriptor degrades to the truth we do know rather than to a
   * blank or a lie.
   */
  const addressScheme = useMemo((): string => {
    if (descriptor === null) return 'ECDSA';
    try {
      return schemeLabel(decodeDescriptor(hexToBytes(descriptor)).scheme);
    } catch {
      return 'ECDSA';
    }
  }, [descriptor]);

  /**
   * Opens the wallet popup and dismisses this tab, so the flow ends somewhere instead of leaving
   * a finished setup page behind the popup.
   *
   * 🔒 NO NEW PERMISSION. `chrome.action.openPopup()` works because the manifest declares `action`;
   * `tabs.getCurrent`/`tabs.remove` need no permission either (only *reading* other tabs' URLs
   * does). Permissions stay exactly `["storage"]` — same reasoning as `chrome.tabs.create` in the
   * service worker.
   *
   * ⚠️ ORDER MATTERS, AND SO DOES THE FAILURE PATH. A Chrome action popup closes when it loses
   * focus, and removing the active tab shifts focus — so the tab is removed only AFTER
   * `openPopup()` has resolved, and only if it resolved. If the popup could not be opened (it
   * needs a user gesture and is unavailable in some builds), the tab is deliberately LEFT OPEN:
   * closing it would strand the user with no wallet and no instructions, whereas the page still
   * carries the "pin QNovaa to your toolbar" hint.
   */
  const openWallet = useCallback((): void => {
    void (async (): Promise<void> => {
      try {
        await chrome.action.openPopup();
      } catch {
        return; // 🔒 leave the tab and its pin hint in place — see above
      }
      try {
        const tab = await chrome.tabs.getCurrent();
        if (tab?.id !== undefined) {
          await chrome.tabs.remove(tab.id);
          return;
        }
      } catch {
        // fall through to the plain-window close
      }
      window.close();
    })();
  }, []);

  const client = clientRef.current;
  if (!ready || !client) {
    return (
      <div className="ob">
        <p data-testid="roundtrip" className="faint">
          Starting the vault…
        </p>
      </div>
    );
  }

  if (route === 'create') {
    return (
      <div className="ob ob--flow">
        <CreateFlow
          client={client}
          enrolPasskey={enrol}
          onDone={onDone}
          onCancel={() => setRoute('welcome')}
        />
      </div>
    );
  }

  if (route === 'import') {
    return (
      <div className="ob ob--flow">
        <ImportFlow
          client={client}
          enrolPasskey={enrol}
          onDone={onDone}
          onCancel={() => setRoute('welcome')}
        />
      </div>
    );
  }

  if (route === 'done' && address !== null) {
    return (
      <div className="ob ob--flow">
        <div className="ob__card">
          <div className="ob__done-mark">
            <Mark size={44} />
          </div>
          <h1 className="display display--sm">You&apos;re set.</h1>
          <p className="lede">Your wallet lives in this browser. Nothing left this device.</p>
          <div className="card" style={{ marginTop: 20 }}>
            <div className="done__addr-head">
              <span className="label">Your first address</span>
              {/*
                🔒 The badge is a SIBLING of the address, never a child. `e2e/helpers.ts` returns
                `getByTestId('address').textContent()` and four webauthn assertions compare that
                string against the popup — any text inside this <p> breaks all of them. The testid
                is `done-scheme`, NOT `scheme-badge`: receive.spec.ts owns that one.
              */}
              <Badge data-testid="done-scheme">{addressScheme}</Badge>
            </div>
            <p data-testid="address" className="address">
              {address}
            </p>
          </div>

          <p className="faint" style={{ marginTop: 14 }}>
            Derived with {addressScheme} — the same recovery phrase also derives your post-quantum keys.
          </p>

          {/* The branch: one seed, two algorithms. This is the answer to "which one made this?" */}
          <div style={{ marginTop: 18 }}>
            <DerivationRail stage="full" wordCount={wordCount} />
          </div>

          <div style={{ marginTop: 22 }}>
            <Button data-testid="open-wallet" onClick={openWallet}>
              Open my wallet
            </Button>
          </div>

          <p className="faint" style={{ marginTop: 14 }}>
            Pin QNovaa to your toolbar — click the puzzle-piece icon, then the pin. You can close
            this tab.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="ob">
      <header className="ob__nav">
        <div className="lockup">
          <Mark size={26} />
          <span className="lockup__word">QNovaa</span>
        </div>
        <span className="faint">Set up your wallet</span>
      </header>

      <div className="ob__hero">
        <div className="ob__pitch">
          {/*
           * 🔒 COPY GUARDRAIL — READ BEFORE EDITING.
           * "quantum-READY", never "quantum-PROOF". We ship ECDSA only; there is zero
           * post-quantum signing in this build (rules.md §3; product.md §6 "engineered PQ-ready",
           * §9 "production PQ waits for the audit"). Claiming immunity we do not have, on a
           * product that holds people's money, is what product.md §8 calls "a fireable offense
           * for the brand" — and the diligence engineer (§4.2) reads this repo.
           *
           * What IS true, and is product.md §1's own one-liner: this is "the wallet you won't
           * have to abandon when quantum computers arrive." Every wallet the reader already owns
           * signs with ECDSA. That fear is real, it is theirs, and we can name it honestly.
           */}
          <span className="eyebrow">The quantum-ready wallet</span>
          <h1 className="display">
            Your wallet has
            <br />
            an expiry date.
            <br />
            <span className="display__accent">This one doesn&apos;t.</span>
          </h1>
          <p className="lede">
            Every wallet you own signs with ECDSA — the same maths a quantum computer breaks.
            QNovaa is built to change its cryptography without changing your address. No migration.
            No new wallet. Nothing to move.
          </p>

          <ul className="proofs">
            {PROOFS.map((proof) => (
              <li key={proof.title}>
                <span className="proofs__tick" aria-hidden="true" />
                <div>
                  <strong>{proof.title}</strong>
                  <p className="faint">{proof.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="ob__actions">
          <div className="ob__card">
            <h2 className="title">Get started</h2>
            <p className="muted" style={{ marginBottom: 18 }}>
              Takes about a minute. You&apos;ll need a pen.
            </p>
            <div className="stack">
              <Button data-testid="goto-create" onClick={() => setRoute('create')}>
                Create a new wallet
              </Button>
              <Button
                data-testid="goto-import"
                variant="secondary"
                onClick={() => setRoute('import')}
              >
                I have a recovery phrase
              </Button>
            </div>
            <p className="faint" style={{ marginTop: 18 }}>
              Self-custody. We have no server, no account, and nothing to hand over.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
