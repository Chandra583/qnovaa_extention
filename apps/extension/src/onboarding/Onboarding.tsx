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
 * master seed derives every future scheme's keys, so today's twelve words already back up the
 * post-quantum accounts that don't exist yet (§6).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { PrfEnrollment } from '@qnovaa/core';
import { VaultClient } from '../popup/vault/client';
import { ChromeStorageAdapter } from '../popup/vault/storage';
import { enrolPasskey } from '../popup/auth/enrol';
import { isPasskeyAvailable, type PasskeyMeta } from '../popup/auth/webauthn';
import { CreateFlow } from '../popup/onboarding/CreateFlow';
import { ImportFlow } from '../popup/onboarding/ImportFlow';
import { Button, Mark } from '../popup/ui';

type Route = 'welcome' | 'create' | 'import' | 'done';

/** The three things that are true TODAY. No forward-looking claims. */
const PROOFS = [
  { title: 'Passkey unlock', body: 'Your fingerprint, not a password. Nothing to forget, nothing to phish.' },
  { title: 'Verified backup', body: 'You must prove you saved your phrase before you can receive a single coin.' },
  { title: 'Built for post-quantum', body: 'One seed derives every future scheme. No migration, no new address.' },
];

export function Onboarding(): ReactElement {
  const clientRef = useRef<VaultClient | null>(null);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<Route>('welcome');
  const [passkey, setPasskey] = useState<PasskeyMeta | null>(null);
  const [available, setAvailable] = useState(false);
  const [address, setAddress] = useState<string | null>(null);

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

  const onDone = useCallback((addr: string): void => {
    setAddress(addr);
    setRoute('done');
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
            <span className="label">Your first address</span>
            <p data-testid="address" className="address">
              {address}
            </p>
          </div>
          <p className="faint" style={{ marginTop: 20 }}>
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
          {/* 🔒 True today. Never "quantum-proof" — we ship ECDSA (product.md §6, §9). */}
          <h1 className="display">
            One seed.
            <br />
            <span className="display__accent">Every era.</span>
          </h1>
          <p className="lede">
            Most people who lose crypto aren&apos;t hacked — they lose their keys. QNovaa is built
            so you don&apos;t.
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
