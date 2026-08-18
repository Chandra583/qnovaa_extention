/**
 * Import-wallet flow (phases.md 1.4.3): 12/24 words with per-word BIP-39 validation and a
 * checksum check, then the same passkey + passphrase setup as create.
 *
 * 🔒 The phrase is TYPED by the user, so it necessarily exists on the main thread — that is
 * inherent to importing and cannot be designed away. What we can control, and do:
 *   - it lives in ONE transient component state, wiped on submit/cancel;
 *   - it never enters the zustand store, storage, or any log;
 *   - validation and the checksum happen IN THE WORKER (the BIP-39 wordlist never ships to the
 *     popup — that would put crypto machinery on the main thread, breaking the 1.2 boundary);
 *   - backupVerified is implied: the user already holds the phrase.
 */
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import type { PrfEnrollment } from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import { Button, Field, Notice, Screen } from '../ui';

interface Props {
  readonly client: VaultClient;
  readonly enrolPasskey: (client: VaultClient) => Promise<PrfEnrollment | undefined>;
  /** Address plus its 4-byte descriptor — see the note on CreateFlow's `onDone`. */
  readonly onDone: (address: string, descriptor: string, wordCount: number) => void;
  readonly onCancel: () => void;
}

function splitWords(draft: string): string[] {
  return draft.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function ImportFlow({ client, enrolPasskey, onDone, onCancel }: Props): ReactElement {
  const [draft, setDraft] = useState(''); // 🔒 transient — the typed phrase
  const [passphrase, setPassphrase] = useState('');
  const [check, setCheck] = useState<{ wordValid: boolean[]; checksumOk: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const words = useMemo(() => splitWords(draft), [draft]);
  const complete = words.length === 12 || words.length === 24;

  /** Asks the WORKER to validate — the wordlist lives there, not here. */
  const onCheck = useCallback(async (): Promise<void> => {
    if (words.length === 0) {
      setCheck(null);
      return;
    }
    try {
      setCheck(await client.checkPhrase(words));
    } catch {
      setCheck(null);
    }
  }, [client, words]);

  const badWords = useMemo(
    () =>
      (check?.wordValid ?? [])
        .map((ok, i) => (ok ? null : i + 1))
        .filter((n): n is number => n !== null),
    [check],
  );

  const invalid = badWords.length > 0 || (complete && check?.checksumOk === false);

  const onImport = useCallback(async (): Promise<void> => {
    if (passphrase.length < 8) {
      setNotice('Use at least 8 characters for the passphrase.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      let prf: PrfEnrollment | undefined;
      try {
        prf = await enrolPasskey(client);
      } catch {
        prf = undefined;
      }
      const { address, descriptor } = await client.importWallet(words.join(' '), passphrase, prf);
      setDraft(''); // 🔒 wipe the typed phrase
      setPassphrase('');
      // An import may legitimately be 12 words — the done screen must say what the user
      // actually typed, not what a new wallet would have had.
      onDone(address, descriptor, words.length);
    } catch {
      // 🔒 the worker rejects a bad checksum; never echo the phrase back
      setNotice('That recovery phrase is not valid.');
    } finally {
      setBusy(false);
    }
  }, [client, enrolPasskey, onDone, passphrase, words]);

  const abandon = useCallback((): void => {
    setDraft('');
    setPassphrase('');
    onCancel();
  }, [onCancel]);

  return (
    <Screen
      title="Import a wallet"
      subtitle="Enter your 12- or 24-word recovery phrase."
      footer={
        <Button variant="ghost" onClick={abandon}>
          Back
        </Button>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="label" htmlFor="phrase">
            Recovery phrase
          </label>
          <textarea
            id="phrase"
            data-testid="phrase"
            rows={4}
            autoComplete="off"
            spellCheck={false}
            placeholder="word1 word2 word3 …"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void onCheck()}
            className={`input input--mono${invalid ? ' input--invalid' : ''}`}
          />
        </div>

        <div className="stack-sm">
          <p data-testid="wordcount" className="faint">
            {words.length} word{words.length === 1 ? '' : 's'}
            {complete ? '' : ' — needs 12 or 24'}
          </p>
          {badWords.length > 0 && (
            <p data-testid="bad-words" className="notice notice--danger">
              Not in the BIP-39 wordlist: word {badWords.join(', ')}
            </p>
          )}
          {check?.checksumOk === false && badWords.length === 0 && complete && (
            <p data-testid="bad-checksum" className="notice notice--danger">
              Checksum failed — a word is wrong or out of order.
            </p>
          )}
          {check?.checksumOk === true && (
            <p data-testid="phrase-ok" className="notice notice--ok">
              Phrase looks valid.
            </p>
          )}
        </div>

        <Field
          data-testid="passphrase"
          id="passphrase"
          label="New passphrase"
          type="password"
          placeholder="At least 8 characters"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <Button
          data-testid="import"
          disabled={busy || !complete || !passphrase}
          onClick={() => void onImport()}
        >
          {busy ? 'Importing…' : 'Import wallet'}
        </Button>
        <Notice text={notice} tone="danger" />
      </div>
    </Screen>
  );
}
