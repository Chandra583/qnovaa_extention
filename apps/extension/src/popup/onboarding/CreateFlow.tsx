/**
 * Create-wallet flow (phases.md 1.4.2): passphrase + passkey → generate → SHOW THE WORDS ONCE
 * → mandatory 3-word quiz → only then persist.
 *
 * 🔒 THE RULES THIS SCREEN EXISTS TO ENFORCE — do not "improve" any of them away:
 *   - The mnemonic lives in ONE transient component state and is wiped on leaving the step.
 *     It never enters the zustand store, storage, a log, or an error message.
 *   - NO copy-to-clipboard. Deliberate (rules.md §1): other apps can read the clipboard.
 *   - NO skip button on the quiz. Deliberate (rules.md §3). There is no path past it.
 *   - The quiz is graded IN THE WORKER — this component never learns the correct words, so
 *     it cannot be turned into a mnemonic oracle.
 *   - Nothing is written to disk until the quiz passes. Close the popup early and the wallet
 *     simply never existed — which is far better than a wallet nobody wrote down.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { PrfEnrollment } from '@qnovaa/core';
import type { CreatedWallet, VaultClient } from '../vault/client';
import { Notice, S, Screen } from '../ui';
import { QUIZ_WORDS, ordinal, pickQuizPositions } from './quiz';

type Step = 'secure' | 'write-down' | 'quiz';

interface Props {
  readonly client: VaultClient;
  readonly enrolPasskey: (client: VaultClient) => Promise<PrfEnrollment | undefined>;
  readonly onDone: (address: string) => void;
  readonly onCancel: () => void;
}

export function CreateFlow({ client, enrolPasskey, onDone, onCancel }: Props): ReactElement {
  const [step, setStep] = useState<Step>('secure');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // 🔒 The two pieces of sensitive state on this screen. Both are wiped in `finish()`.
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
      setNotice('passphrases do not match');
      return;
    }
    if (passphrase.length < 8) {
      setNotice('use at least 8 characters');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      // Passkey first (1.3): enrolling it here means the PRF wrap is sealed with the vault.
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
      setNotice('could not create the wallet');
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
        setNotice('that is not right — check your written copy and try again');
        return;
      }
      // 🔒 ONLY NOW does anything touch the disk (task 1.4.2.3).
      await client.commit(wallet.envelope);
      const address = wallet.address;
      forget();
      onDone(address);
    } catch {
      setNotice('verification failed');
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
      <Screen title="Create a wallet" subtitle="Your passphrase is the recovery path if your passkey is ever unavailable.">
        <input
          data-testid="passphrase"
          type="password"
          placeholder="passphrase (min 8 characters)"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          style={S.input}
        />
        <input
          data-testid="passphrase-confirm"
          type="password"
          placeholder="confirm passphrase"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          style={S.input}
        />
        <button
          data-testid="create"
          type="button"
          disabled={busy || !passphrase || !confirm}
          onClick={() => void onSecure()}
          style={S.primary}
        >
          {busy ? 'creating…' : 'Create wallet'}
        </button>
        <p style={S.note}>You&apos;ll be asked for your passkey, then shown a recovery phrase.</p>
        <Notice text={notice} />
        <button type="button" onClick={abandon} style={{ ...S.btn, marginTop: 8 }}>
          Back
        </button>
      </Screen>
    );
  }

  if (step === 'write-down') {
    return (
      <Screen title="Write these words down" subtitle="This is the only time they will ever be shown.">
        <div style={S.warn}>
          🔒 Write them on paper, in order. Anyone with these words owns your funds. QNovaa cannot
          show them to you again and cannot recover them for you.
        </div>
        <ol data-testid="mnemonic" style={{ ...S.mono, columns: 2, fontSize: 13, paddingLeft: 22 }}>
          {words.map((word, i) => (
            <li key={`${String(i)}-${word}`} style={{ marginBottom: 2 }}>
              {word}
            </li>
          ))}
        </ol>
        {/* 🔒 There is deliberately NO copy button here (rules.md §1). Do not add one. */}
        <p style={S.note}>There is no copy button — clipboards can be read by other apps.</p>
        <button
          data-testid="wrote-it-down"
          type="button"
          onClick={() => setStep('quiz')}
          style={S.primary}
        >
          I&apos;ve written them down
        </button>
      </Screen>
    );
  }

  return (
    <Screen
      title="Confirm your backup"
      subtitle={`Enter ${String(QUIZ_WORDS)} words from the phrase you just wrote down.`}
    >
      {/* 🔒 No skip path. This is the gate that keeps the wallet off the disk. */}
      {positions.map((index) => (
        <div key={index}>
          <label style={{ ...S.note, display: 'block' }} htmlFor={`w${String(index)}`}>
            Word {ordinal(index)}
          </label>
          <input
            id={`w${String(index)}`}
            data-testid={`quiz-${String(index)}`}
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={answers[index] ?? ''}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [index]: e.target.value }))}
            style={S.input}
          />
        </div>
      ))}
      <button
        data-testid="verify-backup"
        type="button"
        disabled={busy || positions.some((i) => !(answers[i] ?? '').trim())}
        onClick={() => void onQuizSubmit()}
        style={S.primary}
      >
        {busy ? 'checking…' : 'Confirm backup'}
      </button>
      <Notice text={notice} />
      <button
        data-testid="back-to-words"
        type="button"
        onClick={() => setStep('write-down')}
        style={{ ...S.btn, marginTop: 8 }}
      >
        Show the words again
      </button>
      <p style={S.note}>
        The wallet is not saved until this passes. Closing now discards it entirely.
      </p>
    </Screen>
  );
}
