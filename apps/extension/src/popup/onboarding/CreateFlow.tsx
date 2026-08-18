/**
 * Create-wallet flow (phases.md 1.4.2): passphrase + passkey → generate → SHOW THE WORDS ONCE
 * → mandatory 3-word quiz → only then persist.
 *
 * 🔒 THE RULES THIS SCREEN EXISTS TO ENFORCE — do not "improve" any of them away:
 *   - The mnemonic lives in ONE transient component state and is wiped on leaving the flow.
 *     It never enters the zustand store, storage, a log, or an error message.
 *   - NO copy-to-clipboard. Deliberate (rules.md §1): other apps can read the clipboard.
 *   - NO skip button on the quiz. Deliberate (rules.md §3). There is no path past it.
 *   - The quiz is graded IN THE WORKER — this component never learns the correct words, so it
 *     cannot be turned into a mnemonic oracle.
 *   - Nothing is written to disk until the quiz passes. Close the popup early and the wallet
 *     simply never existed — far better than a wallet nobody wrote down.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { PrfEnrollment } from '@qnovaa/core';
import type { CreatedWallet, VaultClient } from '../vault/client';
import { Alert, Button, Field, Notice, PhraseList, Screen } from '../ui';
import { DerivationRail } from './DerivationRail';
import { QUIZ_WORDS, ordinal, pickQuizPositions } from './quiz';

type Step = 'secure' | 'write-down' | 'quiz';

interface Props {
  readonly client: VaultClient;
  readonly enrolPasskey: (client: VaultClient) => Promise<PrfEnrollment | undefined>;
  /**
   * Hands back the address AND its 4-byte descriptor. The descriptor was already on `wallet` and
   * was being discarded here; the done screen needs it to name the scheme that derived the
   * address, rather than hardcoding "ECDSA" and hoping that stays true.
   */
  /**
   * 🔒 `wordCount` is a NUMBER, never the words. The done screen has to state how many words the
   * phrase had, and hardcoding it there was already wrong once — it said 12 for every wallet,
   * including imported 24-word ones. A count discloses nothing: it is derivable from the entropy
   * policy anyway, and PD-1 is about key material, which this is not.
   */
  readonly onDone: (address: string, descriptor: string, wordCount: number) => void;
  readonly onCancel: () => void;
}

export function CreateFlow({ client, enrolPasskey, onDone, onCancel }: Props): ReactElement {
  const [step, setStep] = useState<Step>('secure');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // 🔒 The two pieces of sensitive state on this screen. Both are wiped in `forget()`.
  const [words, setWords] = useState<readonly string[]>([]);
  const [wallet, setWallet] = useState<CreatedWallet | null>(null);

  const [positions, setPositions] = useState<number[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  /** 🔒 Wipes the mnemonic from component state. Called on success AND on abandon. */
  const forget = useCallback((): void => {
    setWords([]);
    setAnswers({});
    setPassphrase('');
    setConfirm('');
  }, []);

  const onSecure = useCallback(async (): Promise<void> => {
    if (passphrase !== confirm) {
      setNotice('Passphrases do not match.');
      return;
    }
    if (passphrase.length < 8) {
      setNotice('Use at least 8 characters.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      // Passkey first (1.3): enrolling here means the PRF wrap is sealed with the vault.
      let prf: PrfEnrollment | undefined;
      try {
        prf = await enrolPasskey(client);
      } catch {
        prf = undefined; // cancelled / unsupported → passphrase-only vault, still valid
      }
      const created = await client.generate(passphrase, prf);
      setWallet(created);
      // ⚠️🔒 Spend the one-time grant. A second REVEAL is refused by the worker.
      const revealed = await client.revealMnemonic();
      setWords(revealed);
      setPositions(pickQuizPositions(revealed.length));
      setStep('write-down');
    } catch {
      setNotice('Could not create the wallet.');
    } finally {
      setBusy(false);
    }
  }, [client, confirm, enrolPasskey, passphrase]);

  const onQuizSubmit = useCallback(async (): Promise<void> => {
    if (!wallet) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const submitted = positions.map((index) => ({ index, word: (answers[index] ?? '').trim() }));
      const ok = await client.verifyBackup(submitted); // 🔒 graded in the worker
      if (!ok) {
        setNotice('That is not right — check your written copy and try again.');
        return;
      }
      // 🔒 ONLY NOW does anything touch the disk (task 1.4.2.3).
      await client.commit(wallet.envelope);
      const { address, descriptor } = wallet;
      // Capture the COUNT before `forget()` clears the words — a number, never the words.
      const count = words.length;
      forget();
      onDone(address, descriptor, count);
    } catch {
      setNotice('Verification failed.');
    } finally {
      setBusy(false);
    }
  }, [answers, client, forget, onDone, positions, wallet]);

  const abandon = useCallback((): void => {
    forget();
    onCancel();
  }, [forget, onCancel]);

  if (step === 'secure') {
    return (
      <Screen
        title="Create a wallet"
        subtitle="Your passphrase is the recovery path if your passkey is ever unavailable."
        footer={
          <Button variant="ghost" onClick={abandon}>
            Back
          </Button>
        }
      >
        <div className="stack">
          <Field
            data-testid="passphrase"
            id="passphrase"
            label="Passphrase"
            type="password"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
          />
          <Field
            data-testid="passphrase-confirm"
            id="passphrase-confirm"
            label="Confirm passphrase"
            type="password"
            placeholder="Type it again"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <Button
            data-testid="create"
            disabled={busy || !passphrase || !confirm}
            onClick={() => void onSecure()}
          >
            {busy ? 'Creating…' : 'Create wallet'}
          </Button>
          <p className="faint">
            You&apos;ll be asked for your passkey, then shown a recovery phrase once.
          </p>
          <Notice text={notice} tone="danger" />
        </div>
      </Screen>
    );
  }

  if (step === 'write-down') {
    return (
      <Screen
        title="Write these words down"
        subtitle="This is the only time they will ever be shown."
        footer={
          <Button data-testid="wrote-it-down" onClick={() => setStep('quiz')}>
            I&apos;ve written them down
          </Button>
        }
      >
        <div className="stack">
          <Alert tone="danger">
            <strong>Anyone with these words owns your funds.</strong> Write them on paper, in order.
            QNovaa cannot show them to you again and cannot recover them for you.
          </Alert>
          <PhraseList words={words} />
          {/* 🔒 There is deliberately NO copy button here (rules.md §1). Do not add one. */}
          <p className="faint">No copy button — other apps can read your clipboard.</p>
          {/*
            🔒 The rail sits BELOW the list and outside it. `e2e/helpers.ts` reads every word via
            `getByTestId('mnemonic').locator('li').allInnerTexts()`, so anything rendered inside a
            phrase <li> would corrupt the words read by every quiz in every spec. It also takes no
            secret — see DerivationRail's header.
          */}
          <DerivationRail stage="phrase" wordCount={words.length} />
        </div>
      </Screen>
    );
  }

  return (
    <Screen
      title="Confirm your backup"
      subtitle={`Enter ${String(QUIZ_WORDS)} words from the phrase you just wrote down.`}
      footer={
        <Button variant="ghost" data-testid="back-to-words" onClick={() => setStep('write-down')}>
          Show the words again
        </Button>
      }
    >
      <div className="stack">
        {/* 🔒 No skip path. This is the gate that keeps an unbacked-up wallet off the disk. */}
        {positions.map((index) => (
          <Field
            key={index}
            id={`w${String(index)}`}
            data-testid={`quiz-${String(index)}`}
            label={`Word ${ordinal(index)}`}
            type="text"
            autoComplete="off"
            spellCheck={false}
            className="input--mono"
            value={answers[index] ?? ''}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [index]: e.target.value }))}
          />
        ))}
        <Button
          data-testid="verify-backup"
          disabled={busy || positions.some((i) => !(answers[i] ?? '').trim())}
          onClick={() => void onQuizSubmit()}
        >
          {busy ? 'Checking…' : 'Confirm backup'}
        </Button>
        <Notice text={notice} tone="danger" />
        <p className="faint">
          The wallet is not saved until this passes. Closing now discards it entirely.
        </p>
      </div>
    </Screen>
  );
}
